// Tables for the bank finder: short reports from students about opening an account.
// Reports never hold account numbers, balances or ID documents.
export const BANK_SCHEMA = `
CREATE TABLE IF NOT EXISTS bank_reports (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  country TEXT NOT NULL,
  bank_id TEXT NOT NULL,
  school TEXT NOT NULL,
  branch TEXT NOT NULL,
  documents TEXT NOT NULL,
  accepted TEXT NOT NULL CHECK (accepted IN ('yes', 'no', 'partly')),
  how_long TEXT NOT NULL,
  surprise TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS bank_reports_by_bank ON bank_reports (country, bank_id, created_at);
`;
