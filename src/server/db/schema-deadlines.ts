// Tables for deadlines and reminders (B1).
export const DEADLINE_SCHEMA = `
CREATE TABLE IF NOT EXISTS deadlines (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  due_at TIMESTAMPTZ NOT NULL,
  source_tz TEXT NOT NULL,
  source_sentence TEXT NOT NULL,
  needs_answer_from TEXT,
  playbook_id TEXT,
  job_id TEXT,
  confirmed_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS reminders (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  remind_at TIMESTAMPTZ NOT NULL,
  about TEXT NOT NULL DEFAULT '',
  deadline_id TEXT,
  moved_note TEXT,
  created_by TEXT NOT NULL DEFAULT 'student',
  created_at TIMESTAMPTZ NOT NULL
);
`;
