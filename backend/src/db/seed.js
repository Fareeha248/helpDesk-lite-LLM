const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { calculateDueAt } = require('../services/sla');

const SAMPLE_SUBJECTS = [
  { title: 'Cannot log into dashboard', desc: 'Getting invalid session error after entering password.', cat: 'Account', pri: 'High' },
  { title: 'Invoice PDF fails to download', desc: 'Clicking download invoice for November shows a blank page.', cat: 'Billing', pri: 'Medium' },
  { title: 'App crashes on mobile upload', desc: 'Uploading a screenshot from iPhone causes the screen to freeze.', cat: 'Technical', pri: 'High' },
  { title: 'Need to update company billing email', desc: 'Please change our billing contact email to finance@example.com.', cat: 'Billing', pri: 'Low' },
  { title: 'Two-factor authentication code not arriving', desc: 'SMS verification code has not arrived after 10 minutes.', cat: 'Account', pri: 'High' },
  { title: 'Export CSV missing recent rows', desc: 'When exporting reports, entries from today are missing.', cat: 'Technical', pri: 'Medium' },
  { title: 'Question about annual plan discount', desc: 'Do you offer a discount if we switch from monthly to yearly?', cat: 'General', pri: 'Low' },
  { title: 'Charged twice for monthly subscription', desc: 'My card statement shows two identical charges on Monday.', cat: 'Billing', pri: 'High' },
  { title: 'Dark mode text hard to read', desc: 'Labels on the settings page have low contrast in dark mode.', cat: 'Technical', pri: 'Low' },
  { title: 'Cannot invite new team member', desc: 'The invite button stays disabled after typing a valid email.', cat: 'Account', pri: 'Medium' },
  { title: 'API webhook returning 502 error', desc: 'Our order webhook started failing with 502 Bad Gateway an hour ago.', cat: 'Technical', pri: 'High' },
  { title: 'How to cancel unused seats?', desc: 'We have 3 extra user seats we no longer need next month.', cat: 'General', pri: 'Low' },
];

const STATUSES = ['Open', 'In Progress', 'Waiting on Requester', 'Resolved', 'Closed'];

function randomItem(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

async function seed() {
  const client = await pool.connect();
  try {
    console.log('Seeding database...');
    await client.query('BEGIN');

    await client.query(
      'TRUNCATE TABLE ticket_history, comments, tickets, users RESTART IDENTITY CASCADE'
    );

    const passwordHash = await bcrypt.hash('password123', 10);

    // 1. Seed 1 Admin
    const adminRes = await client.query(
      `INSERT INTO users (name, email, password_hash, role, can_login)
       VALUES ('Admin User', 'admin@helpdesk.test', $1, 'admin', TRUE)
       RETURNING id, name, email, role`,
      [passwordHash]
    );
    const admin = adminRes.rows[0];

    // 2. Seed 1 LLM Agent (cannot log in)
    const llmRes = await client.query(
      `INSERT INTO users (name, email, password_hash, role, can_login)
       VALUES ('LLM Support Agent', 'llm-agent@helpdesk.test', 'DISABLED_NO_LOGIN', 'agent', FALSE)
       RETURNING id, name, email, role`
    );
    const llmAgent = llmRes.rows[0];

    // 3. Seed 4 Requesters
    const requesterList = [
      ['Ali Requester', 'ali@helpdesk.test'],
      ['Hina Requester', 'hina@helpdesk.test'],
      ['Omar Requester', 'omar@helpdesk.test'],
      ['Ayesha Requester', 'ayesha@helpdesk.test']
    ];

    const requesters = [];
    for (const [name, email] of requesterList) {
      const res = await client.query(
        `INSERT INTO users (name, email, password_hash, role, can_login)
         VALUES ($1, $2, $3, 'requester', TRUE)
         RETURNING id, name, email, role`,
        [name, email, passwordHash]
      );
      requesters.push(res.rows[0]);
    }

    // 4. Seed 220 Tickets
    const TOTAL_TICKETS = 220;
    const now = Date.now();

    for (let i = 1; i <= TOTAL_TICKETS; i++) {
      const sample = SAMPLE_SUBJECTS[i % SAMPLE_SUBJECTS.length];
      const requester = randomItem(requesters);
      const status = STATUSES[i % STATUSES.length];

      let assigneeId = null;
      let llmStopped = true;

      if (status === 'Open') {
        assigneeId = null; // Unassigned waiting for Admin
        llmStopped = true;
      } else if (status === 'Waiting on Requester' && i % 2 === 0) {
        assigneeId = llmAgent.id; // Handled by LLM
        llmStopped = false;
      } else {
        assigneeId = admin.id; // Taken over by Admin
        llmStopped = true;
      }

      const hoursAgo = Math.floor(Math.random() * 24 * 14) + 1;
      const createdAt = new Date(now - hoursAgo * 60 * 60 * 1000);
      const dueAt = calculateDueAt(sample.pri, createdAt);

      let resolvedAt = null;
      if (status === 'Resolved' || status === 'Closed') {
        const resolveHours = Math.floor(Math.random() * 30) + 1;
        resolvedAt = new Date(
          Math.min(now, createdAt.getTime() + resolveHours * 60 * 60 * 1000)
        );
      }

      const aiStatus = Math.random() < 0.8 ? 'accepted' : 'overridden';

      const ticketRes = await client.query(
        `INSERT INTO tickets (
           title, description, status, priority, category,
           ai_suggested_priority, ai_suggested_category, ai_suggestion_status,
           llm_stopped, message_seq, ai_replied_seq,
           requester_id, assignee_id, due_at, resolved_at, created_at, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 1, 1, $10, $11, $12, $13, $14, $14)
         RETURNING id`,
        [
          `${sample.title} (#${i})`,
          `${sample.desc} Reference code: HD-${1000 + i}.`,
          status,
          sample.pri,
          sample.cat,
          sample.pri,
          sample.cat,
          aiStatus,
          llmStopped,
          requester.id,
          assigneeId,
          dueAt,
          resolvedAt,
          createdAt,
        ]
      );

      const ticketId = ticketRes.rows[0].id;

      // Sample comments & history on first 40 tickets
      if (i <= 40) {
        if (status === 'Open') {
          await client.query(
            `INSERT INTO comments (ticket_id, author_id, body, is_internal, created_at)
             VALUES ($1, $2, $3, FALSE, $4), ($1, $2, $5, TRUE, $4)`,
            [
              ticketId,
              llmAgent.id,
              'Thank you for reaching out. A human support admin will follow up with you shortly.',
              createdAt,
              'LLM Handoff Reason: Requires Admin inspection of account or billing records.',
            ]
          );
        } else {
          await client.query(
            `INSERT INTO comments (ticket_id, author_id, body, is_internal, created_at)
             VALUES ($1, $2, $3, FALSE, $4)`,
            [
              ticketId,
              llmAgent.id,
              'Please try clearing your browser cache and signing in again. Let me know if it still fails!',
              createdAt,
            ]
          );

          if (assigneeId === admin.id) {
            await client.query(
              `INSERT INTO comments (ticket_id, author_id, body, is_internal, created_at)
               VALUES ($1, $2, $3, TRUE, $4)`,
              [
                ticketId,
                admin.id,
                'Internal note: Admin took over and checked server logs.',
                new Date(createdAt.getTime() + 15 * 60 * 1000),
              ]
            );
            await client.query(
              `INSERT INTO ticket_history (ticket_id, changed_by, field_name, old_value, new_value, created_at)
               VALUES ($1, $2, 'assignee_id', 'LLM Support Agent', 'Admin User (#1)', $3)`,
              [ticketId, admin.id, new Date(createdAt.getTime() + 10 * 60 * 1000)]
            );
          }
        }
      }
    }

    await client.query('COMMIT');
    console.log(`Seeded 1 Admin, 1 LLM Agent (no login), 4 Requesters, and ${TOTAL_TICKETS} tickets!`);
    console.log('Demo Logins (password: password123): admin@helpdesk.test | ali@helpdesk.test');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Seed failed:', err);
  } finally {
    client.release();
    await pool.end();
  }
}

seed();