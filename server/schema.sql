CREATE TABLE IF NOT EXISTS tickets (
  id TEXT PRIMARY KEY NOT NULL,
  customer_email TEXT NOT NULL CHECK (length(trim(customer_email)) > 0),
  subject TEXT NOT NULL CHECK (length(trim(subject)) BETWEEN 1 AND 200),
  body TEXT NOT NULL CHECK (length(trim(body)) BETWEEN 1 AND 10000),
  created_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','resolved')),
  priority TEXT NOT NULL CHECK (priority IN ('urgent','high','medium','low')),
  tags TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(tags) AND json_type(tags) = 'array')
) STRICT;

CREATE INDEX IF NOT EXISTS queue_order ON tickets(priority, created_at, id);
CREATE INDEX IF NOT EXISTS created_order ON tickets(created_at, id);
