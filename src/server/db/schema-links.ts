// Tables for the friend link and roommates (A7).
//
// A visitor's free-text questions are ordinary conversations and messages, so they
// go through the same agent loop and policy checker as email. These tables hold
// only what is special to a link: the link itself, who tapped it, and the answers
// to the fixed questions.
export const LINK_SCHEMA = `
CREATE TABLE IF NOT EXISTS links (
  id TEXT PRIMARY KEY,
  -- The long random part of the address. Nothing about the student can be read from it.
  token TEXT NOT NULL UNIQUE,
  job_id TEXT NOT NULL UNIQUE REFERENCES jobs(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('friends', 'roommates')),
  -- What the student is looking for, in a few words: "two roommates for August".
  what TEXT NOT NULL,
  -- The fixed questions, the same for everyone.
  questions JSONB NOT NULL DEFAULT '[]'::jsonb,
  -- What the student wants for each question, and how much it matters.
  preferences JSONB NOT NULL DEFAULT '[]'::jsonb,
  expires_at TIMESTAMPTZ NOT NULL,
  -- The off switch.
  disabled BOOLEAN NOT NULL DEFAULT FALSE,
  max_messages_per_visitor INT NOT NULL DEFAULT 12,
  max_messages_total INT NOT NULL DEFAULT 300,
  max_visitors INT NOT NULL DEFAULT 150,
  messages_total INT NOT NULL DEFAULT 0,
  -- Everyone who ever started, including people who later deleted their answers.
  visitors_total INT NOT NULL DEFAULT 0,
  delete_after_days INT NOT NULL DEFAULT 30,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS link_visitors (
  id TEXT PRIMARY KEY,
  -- The order people arrived in. Used only to keep lists in a steady order.
  seq SERIAL NOT NULL,
  link_id TEXT NOT NULL REFERENCES links(id) ON DELETE CASCADE,
  -- A hash of the random key in the visitor's cookie. The key itself is never stored.
  key_hash TEXT NOT NULL UNIQUE,
  -- A first name only, typed by the visitor. Not verified.
  first_name TEXT NOT NULL,
  -- The room picture they picked instead of a photo.
  room TEXT NOT NULL,
  tz TEXT,
  conversation_id TEXT,
  status TEXT NOT NULL DEFAULT 'started' CHECK (status IN ('started', 'finished', 'blocked')),
  -- Why they were blocked, in plain words.
  blocked_for TEXT,
  messages INT NOT NULL DEFAULT 0,
  -- The comparison with the student's must-haves, made by plain code from the answers alone.
  result JSONB,
  -- Contact details unlock only when both of these are true.
  student_says_yes BOOLEAN NOT NULL DEFAULT FALSE,
  visitor_says_yes BOOLEAN NOT NULL DEFAULT FALSE,
  offered_times JSONB,
  offered_at TIMESTAMPTZ,
  chosen_time TIMESTAMPTZ,
  contact TEXT,
  started_at TIMESTAMPTZ NOT NULL,
  finished_at TIMESTAMPTZ,
  -- Everything about this visitor is deleted at this moment, 30 days after they started.
  delete_after TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS link_visitors_by_link ON link_visitors (link_id, started_at, id);

-- Questions a visitor asked that the assistant could not answer and saved for the student.
-- They are kept here, tied to the one visitor who asked, so an answer can only ever go back to that person.
CREATE TABLE IF NOT EXISTS link_questions (
  id TEXT PRIMARY KEY,
  visitor_id TEXT NOT NULL REFERENCES link_visitors(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL,
  asked TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'answered')),
  created_at TIMESTAMPTZ NOT NULL,
  answered_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS link_answers (
  visitor_id TEXT NOT NULL REFERENCES link_visitors(id) ON DELETE CASCADE,
  question_id TEXT NOT NULL,
  value TEXT NOT NULL,
  at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (visitor_id, question_id)
);
`;
