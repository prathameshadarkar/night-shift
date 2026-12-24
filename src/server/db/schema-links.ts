// Tables for the friend link and roommates (A7).
export const LINK_SCHEMA = `
CREATE TABLE IF NOT EXISTS links (
  id TEXT PRIMARY KEY,
  token TEXT NOT NULL UNIQUE,
  job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('friends', 'roommates')),
  headline TEXT NOT NULL,
  intro TEXT NOT NULL,
  questions JSONB NOT NULL DEFAULT '[]'::jsonb,
  expires_at TIMESTAMPTZ NOT NULL,
  disabled BOOLEAN NOT NULL DEFAULT FALSE,
  max_messages_per_visitor INT NOT NULL DEFAULT 20,
  max_messages_total INT NOT NULL DEFAULT 400,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS link_visitors (
  id TEXT PRIMARY KEY,
  link_id TEXT NOT NULL REFERENCES links(id) ON DELETE CASCADE,
  visitor_key TEXT NOT NULL UNIQUE,
  first_name TEXT NOT NULL,
  room TEXT,
  status TEXT NOT NULL DEFAULT 'started' CHECK (status IN ('started', 'finished', 'blocked', 'deleted')),
  flag TEXT,
  messages INT NOT NULL DEFAULT 0,
  student_says_yes BOOLEAN NOT NULL DEFAULT FALSE,
  visitor_says_yes BOOLEAN NOT NULL DEFAULT FALSE,
  contact TEXT,
  started_at TIMESTAMPTZ NOT NULL,
  finished_at TIMESTAMPTZ,
  delete_after TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS link_answers (
  visitor_id TEXT NOT NULL REFERENCES link_visitors(id) ON DELETE CASCADE,
  question_id TEXT NOT NULL,
  value TEXT NOT NULL,
  at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (visitor_id, question_id)
);

CREATE TABLE IF NOT EXISTS link_messages (
  id SERIAL PRIMARY KEY,
  visitor_id TEXT NOT NULL REFERENCES link_visitors(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  body TEXT NOT NULL,
  at TIMESTAMPTZ NOT NULL
);
`;
