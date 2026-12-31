const express = require('express');
const { z } = require('zod');
const pool = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { calculateDueAt } = require('../services/sla');
const { isValidTransition, ALLOWED_TRANSITIONS } = require('../services/workflow');
const { generateLlmResponse } = require('../services/llmAgent');

const router = express.Router();
router.use(authenticate);

const createTicketSchema = z.object({
  title: z.string().trim().min(3, 'Title must be at least 3 characters').max(200),
  description: z.string().trim().min(5, 'Description must be at least 5 characters'),
});

const updateTicketSchema = z.object({
  status: z
    .enum(['Open', 'In Progress', 'Waiting on Requester', 'Resolved', 'Closed'])
    .optional(),
  priority: z.enum(['Low', 'Medium', 'High']).optional(),
  category: z.enum(['Technical', 'Billing', 'Account', 'General']).optional(),
  ai_suggestion_status: z.enum(['pending', 'accepted', 'overridden', 'unavailable']).optional(),
});

const createCommentSchema = z.object({
  body: z.string().trim().min(1, 'Comment cannot be empty').max(5000),
  is_internal: z.boolean().optional().default(false),
});

function parseId(param) {
  const num = Number(param);
  return Number.isInteger(num) && num > 0 ? num : null;
}

async function getLlmAgent(db = pool) {
  const res = await db.query(
    "SELECT id, name FROM users WHERE role = 'agent' ORDER BY id ASC LIMIT 1"
  );
  return res.rows[0] || null;
}

/**
 * Applies the LLM result inside a row-locked transaction.
 * Guarantees:
 * 1) Never posts if an Admin took over while the LLM call was running.
 * 2) Never posts two AI replies for the same message sequence.
 */
async function applyLlmOutcome({ ticketId, targetSeq, llmAgent, llmResult, isInitialTicket }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const lockRes = await client.query(
      'SELECT * FROM tickets WHERE id = $1 FOR UPDATE',
      [ticketId]
    );
    if (lockRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return null;
    }

    const ticket = lockRes.rows[0];

    // RACE GUARD: Stop immediately if Admin took over, ticket closed/resolved, or already replied
    if (
      ticket.llm_stopped ||
      ticket.assignee_id !== llmAgent.id ||
      ticket.ai_replied_seq >= targetSeq ||
      ['Resolved', 'Closed'].includes(ticket.status)
    ) {
      await client.query('ROLLBACK');
      return ticket;
    }

    const historyEntries = [];
    let nextStatus = ticket.status;
    let nextAssigneeId = ticket.assignee_id;
    let nextLlmStopped = false;
    let nextPriority = ticket.priority;
    let nextCategory = ticket.category;
    let nextAiPriority = ticket.ai_suggested_priority;
    let nextAiCategory = ticket.ai_suggested_category;
    let nextAiStatus = ticket.ai_suggestion_status;
    let nextDueAt = ticket.due_at;

    if (!llmResult.ok) {
      // LLM FAILED: Unassign, leave Open for Admin, record failure in internal note
      nextStatus = 'Open';
      nextAssigneeId = null;
      nextLlmStopped = true;
      if (isInitialTicket) {
        nextAiStatus = 'unavailable';
      }

      await client.query(
        `INSERT INTO comments (ticket_id, author_id, body, is_internal)
         VALUES ($1, $2, $3, TRUE)`,
        [
          ticketId,
          llmAgent.id,
          `LLM Agent Error: ${llmResult.error}. Ticket left Open and unassigned for Admin takeover.`,
        ]
      );

      historyEntries.push({
        field_name: 'assignee_id',
        old_value: llmAgent.name,
        new_value: 'Unassigned',
      });
      if (ticket.status !== 'Open') {
        historyEntries.push({
          field_name: 'status',
          old_value: ticket.status,
          new_value: 'Open',
        });
      }
    } else {
      const { category, priority, reply, needs_human } = llmResult.data;

      // Save AI suggestions on initial ticket (or if not yet overridden)
      if (isInitialTicket || ticket.ai_suggestion_status === 'unavailable') {
        nextAiCategory = category;
        nextAiPriority = priority;
        nextAiStatus = 'pending';
        nextCategory = category;
        if (priority !== ticket.priority) {
          historyEntries.push({
            field_name: 'priority',
            old_value: ticket.priority,
            new_value: priority,
          });
        }
        nextPriority = priority;
        nextDueAt = calculateDueAt(priority, new Date(ticket.created_at));
      }

      if (needs_human) {
        // NEEDS HUMAN: Tell requester a person will follow up, leave Open unassigned, save reason internally
        nextStatus = 'Open';
        nextAssigneeId = null;
        nextLlmStopped = true;

        await client.query(
          `INSERT INTO comments (ticket_id, author_id, body, is_internal)
           VALUES ($1, $2, $3, FALSE)`,
          [
            ticketId,
            llmAgent.id,
            'Thank you for reaching out. A human support admin will follow up with you shortly.',
          ]
        );

        await client.query(
          `INSERT INTO comments (ticket_id, author_id, body, is_internal)
           VALUES ($1, $2, $3, TRUE)`,
          [ticketId, llmAgent.id, `LLM Handoff Reason: ${reply}`]
        );

        historyEntries.push({
          field_name: 'assignee_id',
          old_value: llmAgent.name,
          new_value: 'Unassigned',
        });
        if (ticket.status !== 'Open') {
          historyEntries.push({
            field_name: 'status',
            old_value: ticket.status,
            new_value: 'Open',
          });
        }
      } else {
        // LLM HANDLED IT: Post public reply, move to Waiting on Requester
        nextStatus = 'Waiting on Requester';
        nextAssigneeId = llmAgent.id;
        nextLlmStopped = false;

        await client.query(
          `INSERT INTO comments (ticket_id, author_id, body, is_internal)
           VALUES ($1, $2, $3, FALSE)`,
          [ticketId, llmAgent.id, reply]
        );

        if (ticket.status !== 'Waiting on Requester') {
          historyEntries.push({
            field_name: 'status',
            old_value: ticket.status,
            new_value: 'Waiting on Requester',
          });
        }
      }
    }

    const updatedRes = await client.query(
      `UPDATE tickets
       SET status = $1,
           assignee_id = $2,
           llm_stopped = $3,
           ai_replied_seq = $4,
           priority = $5,
           category = $6,
           ai_suggested_priority = $7,
           ai_suggested_category = $8,
           ai_suggestion_status = $9,
           due_at = $10,
           updated_at = NOW()
       WHERE id = $11
       RETURNING *,
         (due_at < NOW() AND status NOT IN ('Resolved', 'Closed')) AS is_overdue`,
      [
        nextStatus,
        nextAssigneeId,
        nextLlmStopped,
        targetSeq,
        nextPriority,
        nextCategory,
        nextAiPriority,
        nextAiCategory,
        nextAiStatus,
        nextDueAt,
        ticketId,
      ]
    );

    for (const h of historyEntries) {
      await client.query(
        `INSERT INTO ticket_history (ticket_id, changed_by, field_name, old_value, new_value)
         VALUES ($1, $2, $3, $4, $5)`,
        [ticketId, llmAgent.id, h.field_name, h.old_value, h.new_value]
      );
    }

    await client.query('COMMIT');
    return updatedRes.rows[0];
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// ------------------------------------------------------------------
// POST /api/tickets — Create ticket & auto-run LLM Agent once
// ------------------------------------------------------------------
router.post('/', async (req, res, next) => {
  try {
    const parsed = createTicketSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Validation failed',
        details: parsed.error.issues.map((i) => i.message),
      });
    }

    const { title, description } = parsed.data;
    const llmAgent = await getLlmAgent();
    const initialDueAt = calculateDueAt('Medium');

    // Step A: Save ticket immediately (no long lock held during LLM call)
    const insertRes = await pool.query(
      `INSERT INTO tickets (
         title, description, status, priority, category,
         ai_suggestion_status, llm_stopped, message_seq, ai_replied_seq,
         requester_id, assignee_id, due_at
       )
       VALUES ($1, $2, $3, 'Medium', 'General', 'unavailable', $4, 1, 0, $5, $6, $7)
       RETURNING *,
         (due_at < NOW() AND status NOT IN ('Resolved', 'Closed')) AS is_overdue`,
      [
        title,
        description,
        llmAgent ? 'In Progress' : 'Open',
        llmAgent ? false : true,
        req.user.id,
        llmAgent ? llmAgent.id : null,
        initialDueAt,
      ]
    );

    const createdTicket = insertRes.rows[0];

    if (!llmAgent) {
      return res.status(201).json({ ticket: createdTicket });
    }

    // Step B: Call LLM outside any database lock
    const llmResult = await generateLlmResponse({
      title,
      description,
      publicComments: [],
    });

    // Step C: Apply LLM result atomically (respects Admin takeover if one occurred)
    const finalTicket = await applyLlmOutcome({
      ticketId: createdTicket.id,
      targetSeq: 1,
      llmAgent,
      llmResult,
      isInitialTicket: true,
    });

    res.status(201).json({ ticket: finalTicket || createdTicket });
  } catch (err) {
    next(err);
  }
});

// ------------------------------------------------------------------
// GET /api/tickets — DB search, filters (including Unassigned) & pagination
// ------------------------------------------------------------------
router.get('/', async (req, res, next) => {
  try {
    const { search, status, priority, category, overdue, assigned } = req.query;

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const offset = (page - 1) * limit;

    const conditions = [];
    const params = [];

    const addParam = (val) => {
      params.push(val);
      return `$${params.length}`;
    };

    // SECURITY: Requesters only see their own tickets
    if (req.user.role === 'requester') {
      conditions.push(`t.requester_id = ${addParam(req.user.id)}`);
    }

    if (search && search.trim() !== '') {
      const p = addParam(`%${search.trim()}%`);
      conditions.push(`(t.title ILIKE ${p} OR t.description ILIKE ${p})`);
    }

    if (status) conditions.push(`t.status = ${addParam(status)}`);
    if (priority) conditions.push(`t.priority = ${addParam(priority)}`);
    if (category) conditions.push(`t.category = ${addParam(category)}`);

    if (overdue === 'true') {
      conditions.push(`(t.due_at < NOW() AND t.status NOT IN ('Resolved', 'Closed'))`);
    }

    if (assigned === 'unassigned') {
      conditions.push(`t.assignee_id IS NULL`);
    } else if (assigned === 'me') {
      conditions.push(`t.assignee_id = ${addParam(req.user.id)}`);
    } else if (assigned === 'llm') {
      conditions.push(`asg_user.role = 'agent'`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countRes = await pool.query(
      `SELECT COUNT(*)::int AS total
       FROM tickets t
       LEFT JOIN users asg_user ON t.assignee_id = asg_user.id
       ${whereClause}`,
      params
    );
    const total = countRes.rows[0].total;

    const limitParam = addParam(limit);
    const offsetParam = addParam(offset);

    const dataRes = await pool.query(
      `SELECT t.*,
              req_user.name AS requester_name,
              asg_user.name AS assignee_name,
              asg_user.role AS assignee_role,
              (t.due_at < NOW() AND t.status NOT IN ('Resolved', 'Closed')) AS is_overdue
       FROM tickets t
       JOIN users req_user ON t.requester_id = req_user.id
       LEFT JOIN users asg_user ON t.assignee_id = asg_user.id
       ${whereClause}
       ORDER BY t.created_at DESC, t.id DESC
       LIMIT ${limitParam} OFFSET ${offsetParam}`,
      params
    );

    res.json({
      tickets: dataRes.rows,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (err) {
    next(err);
  }
});

// ------------------------------------------------------------------
// GET /api/tickets/:id — Single ticket + comments + history
// ------------------------------------------------------------------
router.get('/:id', async (req, res, next) => {
  try {
    const ticketId = parseId(req.params.id);
    if (!ticketId) return res.status(400).json({ error: 'Invalid ticket ID' });

    const ticketRes = await pool.query(
      `SELECT t.*,
              req_user.name AS requester_name,
              req_user.email AS requester_email,
              asg_user.name AS assignee_name,
              asg_user.role AS assignee_role,
              (t.due_at < NOW() AND t.status NOT IN ('Resolved', 'Closed')) AS is_overdue
       FROM tickets t
       JOIN users req_user ON t.requester_id = req_user.id
       LEFT JOIN users asg_user ON t.assignee_id = asg_user.id
       WHERE t.id = $1`,
      [ticketId]
    );

    if (ticketRes.rows.length === 0) {
      return res.status(404).json({ error: 'Ticket not found' });
    }

    const ticket = ticketRes.rows[0];

    // SECURITY: Requester cannot read another user's ticket even by ID
    if (req.user.role === 'requester' && ticket.requester_id !== req.user.id) {
      return res.status(403).json({
        error: 'Forbidden: you cannot access another user’s ticket',
      });
    }

    // SECURITY: Requesters never receive internal notes
    let commentsSql = `
      SELECT c.id, c.ticket_id, c.author_id, c.body, c.is_internal, c.created_at,
             u.name AS author_name, u.role AS author_role
      FROM comments c
      JOIN users u ON c.author_id = u.id
      WHERE c.ticket_id = $1
    `;
    if (req.user.role === 'requester') {
      commentsSql += ' AND c.is_internal = FALSE';
    }
    commentsSql += ' ORDER BY c.created_at ASC, c.id ASC';

    const commentsRes = await pool.query(commentsSql, [ticketId]);

    const historyRes = await pool.query(
      `SELECT h.id, h.ticket_id, h.changed_by, h.field_name, h.old_value, h.new_value, h.created_at,
              u.name AS changed_by_name
       FROM ticket_history h
       JOIN users u ON h.changed_by = u.id
       WHERE h.ticket_id = $1
       ORDER BY h.created_at DESC, h.id DESC`,
      [ticketId]
    );

    res.json({
      ticket,
      comments: commentsRes.rows,
      history: historyRes.rows,
    });
  } catch (err) {
    next(err);
  }
});

// ------------------------------------------------------------------
// POST /api/tickets/:id/takeover — Admin takes over any non-closed ticket
// ------------------------------------------------------------------
router.post('/:id/takeover', requireRole('admin'), async (req, res, next) => {
  const ticketId = parseId(req.params.id);
  if (!ticketId) return res.status(400).json({ error: 'Invalid ticket ID' });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const lockRes = await client.query(
      'SELECT * FROM tickets WHERE id = $1 FOR UPDATE',
      [ticketId]
    );

    if (lockRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Ticket not found' });
    }

    const current = lockRes.rows[0];
    if (current.status === 'Closed') {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Cannot take over a closed ticket' });
    }

    if (current.assignee_id === req.user.id && current.llm_stopped) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'You have already taken over this ticket' });
    }

    let oldAssigneeLabel = 'Unassigned';
    if (current.assignee_id) {
      const oldUserRes = await client.query('SELECT name FROM users WHERE id = $1', [
        current.assignee_id,
      ]);
      oldAssigneeLabel = oldUserRes.rows[0]?.name || `User #${current.assignee_id}`;
    }

    const newAssigneeLabel = `${req.user.name} (#${req.user.id})`;
    const nextStatus = 'In Progress';

    const updatedRes = await client.query(
      `UPDATE tickets
       SET assignee_id = $1,
           llm_stopped = TRUE,
           status = $2,
           resolved_at = NULL,
           updated_at = NOW()
       WHERE id = $3
       RETURNING *,
         (due_at < NOW() AND status NOT IN ('Resolved', 'Closed')) AS is_overdue`,
      [req.user.id, nextStatus, ticketId]
    );

    await client.query(
      `INSERT INTO ticket_history (ticket_id, changed_by, field_name, old_value, new_value)
       VALUES ($1, $2, 'assignee_id', $3, $4)`,
      [ticketId, req.user.id, oldAssigneeLabel, newAssigneeLabel]
    );

    if (current.status !== nextStatus) {
      await client.query(
        `INSERT INTO ticket_history (ticket_id, changed_by, field_name, old_value, new_value)
         VALUES ($1, $2, 'status', $3, $4)`,
        [ticketId, req.user.id, current.status, nextStatus]
      );
    }

    await client.query('COMMIT');
    res.json({
      message: 'Admin took over ticket. LLM replies stopped.',
      ticket: updatedRes.rows[0],
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// ------------------------------------------------------------------
// PATCH /api/tickets/:id — Update status / override priority & category
// ------------------------------------------------------------------
router.patch('/:id', async (req, res, next) => {
  const ticketId = parseId(req.params.id);
  if (!ticketId) return res.status(400).json({ error: 'Invalid ticket ID' });

  const parsed = updateTicketSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: 'Validation failed',
      details: parsed.error.issues.map((i) => i.message),
    });
  }

  const updates = parsed.data;
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const lockRes = await client.query(
      'SELECT * FROM tickets WHERE id = $1 FOR UPDATE',
      [ticketId]
    );
    if (lockRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Ticket not found' });
    }

    const current = lockRes.rows[0];

    // SECURITY: Ownership & Role restrictions
    if (req.user.role === 'requester') {
      if (current.requester_id !== req.user.id) {
        await client.query('ROLLBACK');
        return res.status(403).json({
          error: 'Forbidden: you cannot modify another user’s ticket',
        });
      }
      // Requesters cannot change priority, category, or AI status
      if (
        updates.priority !== undefined ||
        updates.category !== undefined ||
        updates.ai_suggestion_status !== undefined
      ) {
        await client.query('ROLLBACK');
        return res.status(403).json({
          error: 'Forbidden: only Admins can change category or priority',
        });
      }
      // Requesters can only mark Resolved (or reopen Resolved -> In Progress)
      if (
        updates.status !== undefined &&
        updates.status !== 'Resolved' &&
        !(current.status === 'Resolved' && updates.status === 'In Progress')
      ) {
        await client.query('ROLLBACK');
        return res.status(403).json({
          error: 'Forbidden: requesters can only mark tickets Resolved or reopen them',
        });
      }
    }

    const historyEntries = [];
    let nextStatus = current.status;
    let nextResolvedAt = current.resolved_at;
    let nextLlmStopped = current.llm_stopped;

    if (updates.status !== undefined && updates.status !== current.status) {
      // Humans cannot manually move In Progress -> Open (only LLM handoff/failure does that)
      if (current.status === 'In Progress' && updates.status === 'Open') {
        await client.query('ROLLBACK');
        return res.status(400).json({
          error: "Invalid status transition from 'In Progress' to 'Open'",
        });
      }

      if (!isValidTransition(current.status, updates.status)) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          error: `Invalid status transition from '${current.status}' to '${updates.status}'`,
          allowedNextStatuses: ALLOWED_TRANSITIONS[current.status],
        });
      }

      nextStatus = updates.status;

      if (nextStatus === 'Resolved' || (nextStatus === 'Closed' && !nextResolvedAt)) {
        nextResolvedAt = new Date();
        if (nextStatus === 'Closed') nextLlmStopped = true;
      } else if (nextStatus === 'In Progress') {
        nextResolvedAt = null;
      }

      historyEntries.push({
        field_name: 'status',
        old_value: current.status,
        new_value: nextStatus,
      });
    }

    let nextPriority = current.priority;
    let nextDueAt = current.due_at;
    if (updates.priority !== undefined && updates.priority !== current.priority) {
      nextPriority = updates.priority;
      nextDueAt = calculateDueAt(nextPriority, new Date(current.created_at));
      historyEntries.push({
        field_name: 'priority',
        old_value: current.priority,
        new_value: nextPriority,
      });
    }

    const nextCategory = updates.category ?? current.category;
    let nextAiStatus = updates.ai_suggestion_status ?? current.ai_suggestion_status;

    if (
      !updates.ai_suggestion_status &&
      current.ai_suggested_priority &&
      (updates.priority !== undefined || updates.category !== undefined)
    ) {
      const matchesAi =
        nextPriority === current.ai_suggested_priority &&
        nextCategory === current.ai_suggested_category;
      nextAiStatus = matchesAi ? 'accepted' : 'overridden';
    }

    const updatedRes = await client.query(
      `UPDATE tickets
       SET status = $1,
           priority = $2,
           category = $3,
           due_at = $4,
           resolved_at = $5,
           ai_suggestion_status = $6,
           llm_stopped = $7,
           updated_at = NOW()
       WHERE id = $8
       RETURNING *,
         (due_at < NOW() AND status NOT IN ('Resolved', 'Closed')) AS is_overdue`,
      [
        nextStatus,
        nextPriority,
        nextCategory,
        nextDueAt,
        nextResolvedAt,
        nextAiStatus,
        nextLlmStopped,
        ticketId,
      ]
    );

    for (const h of historyEntries) {
      await client.query(
        `INSERT INTO ticket_history (ticket_id, changed_by, field_name, old_value, new_value)
         VALUES ($1, $2, $3, $4, $5)`,
        [ticketId, req.user.id, h.field_name, h.old_value, h.new_value]
      );
    }

    await client.query('COMMIT');
    res.json({ ticket: updatedRes.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// ------------------------------------------------------------------
// POST /api/tickets/:id/comments — Add public reply or internal note
// ------------------------------------------------------------------
router.post('/:id/comments', async (req, res, next) => {
  const ticketId = parseId(req.params.id);
  if (!ticketId) return res.status(400).json({ error: 'Invalid ticket ID' });

  const parsed = createCommentSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: 'Validation failed',
      details: parsed.error.issues.map((i) => i.message),
    });
  }

  const { body, is_internal } = parsed.data;
  const client = await pool.connect();

  let shouldCallLlm = false;
  let targetSeq = null;
  let llmAgent = null;
  let ticketSnapshot = null;
  let publicComments = [];
  let createdComment = null;

  try {
    await client.query('BEGIN');

    const lockRes = await client.query(
      'SELECT * FROM tickets WHERE id = $1 FOR UPDATE',
      [ticketId]
    );
    if (lockRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Ticket not found' });
    }

    const ticket = lockRes.rows[0];
    ticketSnapshot = ticket;

    if (ticket.status === 'Closed') {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Cannot comment on a closed ticket' });
    }

    // SECURITY: Requesters can only comment on their own tickets & never post internal notes
    if (req.user.role === 'requester') {
      if (ticket.requester_id !== req.user.id) {
        await client.query('ROLLBACK');
        return res.status(403).json({
          error: 'Forbidden: you cannot comment on another user’s ticket',
        });
      }
      if (is_internal) {
        await client.query('ROLLBACK');
        return res.status(403).json({
          error: 'Forbidden: requesters cannot create internal notes',
        });
      }
    }

    const commentRes = await client.query(
      `INSERT INTO comments (ticket_id, author_id, body, is_internal)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [ticketId, req.user.id, body, is_internal]
    );
    createdComment = {
      ...commentRes.rows[0],
      author_name: req.user.name,
      author_role: req.user.role,
    };

    if (req.user.role === 'admin') {
      // Admin public reply sets ticket to Waiting on Requester (and stops LLM)
      if (!is_internal && ticket.status !== 'Waiting on Requester' && ticket.status !== 'Resolved') {
        await client.query(
          `UPDATE tickets SET status = 'Waiting on Requester', llm_stopped = TRUE, updated_at = NOW() WHERE id = $1`,
          [ticketId]
        );
        await client.query(
          `INSERT INTO ticket_history (ticket_id, changed_by, field_name, old_value, new_value)
           VALUES ($1, $2, 'status', $3, 'Waiting on Requester')`,
          [ticketId, req.user.id, ticket.status]
        );
      }
    } else if (req.user.role === 'requester') {
      targetSeq = ticket.message_seq + 1;
      llmAgent = await getLlmAgent(client);

      shouldCallLlm =
        Boolean(llmAgent) &&
        !ticket.llm_stopped &&
        ticket.assignee_id === llmAgent.id &&
        ticket.status !== 'Resolved';

      let nextStatus = ticket.status;
      if (ticket.status === 'Waiting on Requester') {
        nextStatus = 'In Progress';
        await client.query(
          `INSERT INTO ticket_history (ticket_id, changed_by, field_name, old_value, new_value)
           VALUES ($1, $2, 'status', 'Waiting on Requester', 'In Progress')`,
          [ticketId, req.user.id]
        );
      }

      await client.query(
        `UPDATE tickets SET message_seq = $1, status = $2, updated_at = NOW() WHERE id = $3`,
        [targetSeq, nextStatus, ticketId]
      );

      if (shouldCallLlm) {
        // Fetch ONLY public comments for the LLM (never internal notes!)
        const pubRes = await client.query(
          `SELECT c.body, u.role AS author_role
           FROM comments c
           JOIN users u ON c.author_id = u.id
           WHERE c.ticket_id = $1 AND c.is_internal = FALSE
           ORDER BY c.created_at ASC, c.id ASC`,
          [ticketId]
        );
        publicComments = pubRes.rows;
      }
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    return next(err);
  } finally {
    client.release();
  }

  // Run LLM outside DB lock so Admin takeover can interrupt cleanly
  if (shouldCallLlm) {
    try {
      const llmResult = await generateLlmResponse({
        title: ticketSnapshot.title,
        description: ticketSnapshot.description,
        publicComments,
      });

      await applyLlmOutcome({
        ticketId,
        targetSeq,
        llmAgent,
        llmResult,
        isInitialTicket: false,
      });
    } catch (err) {
      console.error('LLM reply error:', err);
    }
  }

  res.status(201).json({ comment: createdComment });
});

module.exports = router;