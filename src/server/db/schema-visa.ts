// Tables for the visa checklist and reminders (B3).
//
// Reminders only. Nothing here holds a visa number, a passport number, a booking-site
// login or anything else about the student's application itself.
export const VISA_SCHEMA = `
CREATE TABLE IF NOT EXISTS visa_steps (
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  step_id TEXT NOT NULL,
  done_at TIMESTAMPTZ,
  PRIMARY KEY (student_id, step_id)
);

-- Which consulate and visa type the student follows, and the last monthly update that was compared.
CREATE TABLE IF NOT EXISTS visa_watch (
  student_id TEXT PRIMARY KEY REFERENCES students(id) ON DELETE CASCADE,
  consulate_id TEXT NOT NULL,
  visa_type TEXT NOT NULL,
  -- The whole last update that was read correctly. The next one is compared with it.
  last_update JSONB,
  last_checked_at TIMESTAMPTZ,
  -- Set when an update did not look as expected. Alerts stop until a developer has looked.
  alerts_stopped BOOLEAN NOT NULL DEFAULT FALSE,
  stopped_reason TEXT,
  -- How many of the six example updates have been played on the screen.
  examples_played INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL
);

-- One row per changed value, ever. The unique key is what stops a replayed update from alerting twice.
CREATE TABLE IF NOT EXISTS visa_alerts (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  consulate_id TEXT NOT NULL,
  visa_type TEXT NOT NULL,
  from_months INT,
  to_months INT,
  published_on TEXT NOT NULL,
  source TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  UNIQUE (student_id, consulate_id, visa_type, published_on)
);

-- Notes for the developer: a page that failed to load, or one whose layout changed.
CREATE TABLE IF NOT EXISTS visa_notices (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('load_failed', 'layout_changed', 'page_changed')),
  detail TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL
);

-- Dates the student wants to be reminded of: interview, document expiry, program start.
CREATE TABLE IF NOT EXISTS visa_dates (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('interview', 'document_expiry', 'program_start')),
  -- The calendar day and time as the student typed them, in the zone they chose.
  on_date TEXT NOT NULL,
  at_time TEXT,
  tz TEXT NOT NULL,
  -- The same moment as an instant. Worked out by code. Empty for a date with no time.
  at TIMESTAMPTZ,
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL
);
`;
