// Tables for the visa checklist and reminders (B3).
export const VISA_SCHEMA = `
CREATE TABLE IF NOT EXISTS visa_steps (
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  step_id TEXT NOT NULL,
  done_at TIMESTAMPTZ,
  PRIMARY KEY (student_id, step_id)
);
`;
