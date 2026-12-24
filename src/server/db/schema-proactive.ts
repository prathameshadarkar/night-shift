// Tables for looking ahead (B2): what was suggested and turned down, the two daily
// check-ins, what was prepared for them, and the official pages a student follows.
export const PROACTIVE_SCHEMA = `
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

-- How often the student has turned down each kind of suggestion. Twice stops that kind.
CREATE TABLE IF NOT EXISTS dismissed_kinds (
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  -- The kind in plain words, for the "What I've stopped suggesting" list.
  label TEXT NOT NULL DEFAULT '',
  times INT NOT NULL DEFAULT 0,
  muted BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (student_id, kind)
);

-- One row for each check-in that ran: the order it settled on and why. Ranking happens
-- here, at the two check-in times, and nowhere else.
CREATE TABLE IF NOT EXISTS checkins (
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  at TIMESTAMPTZ NOT NULL,
  slot TEXT NOT NULL CHECK (slot IN ('morning', 'evening')),
  mode TEXT NOT NULL,
  ranked_by TEXT NOT NULL,
  result JSONB NOT NULL,
  PRIMARY KEY (student_id, at)
);

-- A plan drafted ahead of a check-in. The job stays "planned": nothing is approved, nothing is sent.
CREATE TABLE IF NOT EXISTS prepared_suggestions (
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  candidate_id TEXT NOT NULL,
  job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (student_id, candidate_id)
);

-- Official pages the student asked to follow. Read once a day at most.
CREATE TABLE IF NOT EXISTS followed_pages (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  playbook_id TEXT,
  fingerprint TEXT,
  checked_at TIMESTAMPTZ,
  changed_at TIMESTAMPTZ,
  seen_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL
);
`;
