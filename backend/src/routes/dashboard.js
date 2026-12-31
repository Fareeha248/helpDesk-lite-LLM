const express = require('express');
const pool = require('../config/db');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

router.get('/', authenticate, async (req, res, next) => {
  try {
    const isRequester = req.user.role === 'requester';
    const params = isRequester ? [req.user.id] : [];
    const ownerFilter = isRequester ? 'AND requester_id = $1' : '';

    const priorityRes = await pool.query(
      `SELECT priority, COUNT(*)::int AS count
       FROM tickets
       WHERE status NOT IN ('Resolved', 'Closed') ${ownerFilter}
       GROUP BY priority`,
      params
    );

    const openByPriority = { High: 0, Medium: 0, Low: 0 };
    for (const row of priorityRes.rows) {
      openByPriority[row.priority] = row.count;
    }

    const overdueRes = await pool.query(
      `SELECT COUNT(*)::int AS overdue_count
       FROM tickets
       WHERE due_at < NOW()
         AND status NOT IN ('Resolved', 'Closed')
         ${ownerFilter}`,
      params
    );

    const avgRes = await pool.query(
      `SELECT ROUND(
         AVG(EXTRACT(EPOCH FROM (resolved_at - created_at)) / 3600)::numeric,
         2
       )::float AS avg_hours
       FROM tickets
       WHERE resolved_at IS NOT NULL ${ownerFilter}`,
      params
    );

    const totalsRes = await pool.query(
      `SELECT
         COUNT(*) FILTER (WHERE status NOT IN ('Resolved', 'Closed'))::int AS open_total,
         COUNT(*) FILTER (WHERE status IN ('Resolved', 'Closed'))::int AS resolved_total,
         COUNT(*) FILTER (WHERE status = 'Open' AND assignee_id IS NULL)::int AS unassigned_open
       FROM tickets
       WHERE 1=1 ${ownerFilter}`,
      params
    );

    res.json({
      scope: isRequester ? 'personal' : 'all',
      openByPriority,
      overdueCount: overdueRes.rows[0].overdue_count,
      avgResolutionHours: avgRes.rows[0].avg_hours ?? 0,
      openTotal: totalsRes.rows[0].open_total,
      resolvedTotal: totalsRes.rows[0].resolved_total,
      unassignedOpen: totalsRes.rows[0].unassigned_open,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;