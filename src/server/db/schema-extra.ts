// Tables for Part B: deadlines, suggestions, visa reminders.
export const EXTRA_SCHEMA = `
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

CREATE TABLE IF NOT EXISTS suggestions (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  bucket TEXT NOT NULL CHECK (bucket IN ('tonight', 'can_wait', 'handled')),
  title TEXT NOT NULL,
  why TEXT NOT NULL,
  detail JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'accepted', 'dismissed', 'snoozed')),
  bring_back_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS dismissed_kinds (
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  times INT NOT NULL DEFAULT 0,
  muted BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (student_id, kind)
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

CREATE TABLE IF NOT EXISTS visa_steps (
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  step_id TEXT NOT NULL,
  done_at TIMESTAMPTZ,
  PRIMARY KEY (student_id, step_id)
);
`;
