-- 1. Users table (Requester, Admin, and 1 seeded LLM Agent that cannot log in)
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(255) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role VARCHAR(20) NOT NULL DEFAULT 'requester'
    CHECK (role IN ('requester', 'agent', 'admin')),
  can_login BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Tickets table
CREATE TABLE IF NOT EXISTS tickets (
  id SERIAL PRIMARY KEY,
  title VARCHAR(200) NOT NULL,
  description TEXT NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'Open'
    CHECK (status IN ('Open', 'In Progress', 'Waiting on Requester', 'Resolved', 'Closed')),
  priority VARCHAR(20) NOT NULL DEFAULT 'Medium'
    CHECK (priority IN ('Low', 'Medium', 'High')),
  category VARCHAR(50) NOT NULL DEFAULT 'General',

  -- Stores original LLM suggestions separately from Admin overrides
  ai_suggested_priority VARCHAR(20),
  ai_suggested_category VARCHAR(50),
  ai_suggestion_status VARCHAR(20) NOT NULL DEFAULT 'unavailable'
    CHECK (ai_suggestion_status IN ('pending', 'accepted', 'overridden', 'unavailable')),

  -- Prevents LLM replies after Admin takeover & prevents duplicate replies per message
  llm_stopped BOOLEAN NOT NULL DEFAULT FALSE,
  message_seq INTEGER NOT NULL DEFAULT 1,
  ai_replied_seq INTEGER NOT NULL DEFAULT 0,

  -- Ownership & Assignment
  requester_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assignee_id INTEGER REFERENCES users(id) ON DELETE SET NULL,

  -- SLA & Resolution tracking
  due_at TIMESTAMPTZ NOT NULL,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Comments table (public replies + internal notes hidden from requesters & LLM)
CREATE TABLE IF NOT EXISTS comments (
  id SERIAL PRIMARY KEY,
  ticket_id INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  is_internal BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Ticket History table (who changed status, assignee, or priority and when)
CREATE TABLE IF NOT EXISTS ticket_history (
  id SERIAL PRIMARY KEY,
  ticket_id INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  changed_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  field_name VARCHAR(50) NOT NULL
    CHECK (field_name IN ('status', 'assignee_id', 'priority')),
  old_value TEXT,
  new_value TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tickets_status ON tickets(status);
CREATE INDEX IF NOT EXISTS idx_tickets_priority ON tickets(priority);
CREATE INDEX IF NOT EXISTS idx_tickets_requester ON tickets(requester_id);
CREATE INDEX IF NOT EXISTS idx_tickets_assignee ON tickets(assignee_id);
CREATE INDEX IF NOT EXISTS idx_tickets_due_at ON tickets(due_at);
CREATE INDEX IF NOT EXISTS idx_comments_ticket ON comments(ticket_id);
CREATE INDEX IF NOT EXISTS idx_history_ticket ON ticket_history(ticket_id);