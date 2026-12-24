// The database tables. Plain SQL that works on PGlite and on ordinary PostgreSQL.
// Each area keeps its tables in its own file. The version is worked out from the text below.
import { createHash } from 'node:crypto';
import { BANK_SCHEMA } from './schema-banks';
import { DEADLINE_SCHEMA } from './schema-deadlines';
import { LINK_SCHEMA } from './schema-links';
import { PROACTIVE_SCHEMA } from './schema-proactive';
import { VISA_SCHEMA } from './schema-visa';
import { SIM_SCHEMA } from '../engine/sim';


const CORE_SCHEMA = `
CREATE TABLE IF NOT EXISTS students (
  id TEXT PRIMARY KEY,
  first_name TEXT NOT NULL,
  full_name TEXT NOT NULL,
  subject_pronoun TEXT NOT NULL DEFAULT 'they',
  possessive_pronoun TEXT NOT NULL DEFAULT 'their',
  email TEXT NOT NULL,
  home_tz TEXT NOT NULL,
  home_city TEXT NOT NULL,
  their_tz TEXT NOT NULL,
  their_city TEXT NOT NULL,
  wake_time TEXT NOT NULL DEFAULT '07:00',
  checkin_time TEXT NOT NULL DEFAULT '21:00',
  proactive_mode TEXT NOT NULL DEFAULT 'suggest' CHECK (proactive_mode IN ('wait', 'suggest', 'small')),
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS facts (
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  label TEXT NOT NULL,
  value TEXT NOT NULL,
  sensitivity TEXT NOT NULL CHECK (sensitivity IN ('normal', 'student_id', 'locked')),
  aliases JSONB NOT NULL DEFAULT '[]'::jsonb,
  saved_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (student_id, key)
);

CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  playbook_id TEXT NOT NULL,
  title TEXT NOT NULL,
  goal TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('email', 'link')),
  status TEXT NOT NULL CHECK (status IN ('draft', 'planned', 'running', 'needs_you', 'done', 'stopped', 'taken_over')),
  summary TEXT NOT NULL DEFAULT '',
  detail JSONB NOT NULL DEFAULT '{}'::jsonb,
  brief JSONB,
  first_message TEXT,
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS plan_versions (
  job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  version INT NOT NULL,
  steps JSONB NOT NULL,
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (job_id, version)
);

CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  counterpart_name TEXT NOT NULL,
  counterpart_address TEXT NOT NULL,
  inbound_address TEXT NOT NULL UNIQUE,
  office_hours JSONB,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('out', 'in')),
  author TEXT NOT NULL CHECK (author IN ('student', 'assistant', 'counterpart', 'unknown')),
  kind TEXT NOT NULL,
  from_address TEXT NOT NULL,
  to_address TEXT NOT NULL,
  body TEXT NOT NULL,
  in_reply_to TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('sending', 'sent', 'received', 'set_aside')),
  -- For incoming messages: what the agent finally did about it (reply, hold, ask_student, wake, stop or none).
  handled_as TEXT,
  at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_by_conversation ON messages (conversation_id, at);

-- What the local email adapter has "delivered". One row per message, ever.
CREATE TABLE IF NOT EXISTS outbox (
  idempotency_key TEXT PRIMARY KEY,
  message_id TEXT NOT NULL,
  to_address TEXT NOT NULL,
  reply_to JSONB NOT NULL DEFAULT '[]'::jsonb,
  body TEXT NOT NULL,
  at TIMESTAMPTZ NOT NULL
);

-- Drafts the policy checker refused. Never sent. Kept so the student can see why.
CREATE TABLE IF NOT EXISTS blocked_drafts (
  id SERIAL PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  in_reply_to TEXT,
  body TEXT NOT NULL,
  violations JSONB NOT NULL,
  at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS decision_log (
  id SERIAL PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  conversation_id TEXT,
  about_message_id TEXT,
  at TIMESTAMPTZ NOT NULL,
  step TEXT NOT NULL,
  title TEXT NOT NULL,
  note TEXT NOT NULL,
  data JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS decision_log_by_job ON decision_log (job_id, id);

-- Things the morning report shows: decisions, questions, wake-ups, flags and settled results.
CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('decision', 'question', 'wake', 'flag', 'settled')),
  title TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  about_message_id TEXT,
  suggestion JSONB,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'later')),
  resolution TEXT,
  created_at TIMESTAMPTZ NOT NULL,
  resolved_at TIMESTAMPTZ
);

-- The durable job queue: scheduled sends, waiting on replies, follow-ups, reports.
CREATE TABLE IF NOT EXISTS queue (
  id SERIAL PRIMARY KEY,
  kind TEXT NOT NULL,
  run_at TIMESTAMPTZ NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'done', 'failed', 'cancelled')),
  dedupe_key TEXT NOT NULL UNIQUE,
  attempts INT NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL,
  finished_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS queue_due ON queue (status, run_at, id);

CREATE TABLE IF NOT EXISTS control (
  id INT PRIMARY KEY CHECK (id = 1),
  stop_all BOOLEAN NOT NULL DEFAULT FALSE,
  stopped_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS sim_clock (
  id INT PRIMARY KEY CHECK (id = 1),
  now TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS model_usage (
  id SERIAL PRIMARY KEY,
  at TIMESTAMPTZ NOT NULL,
  model TEXT NOT NULL,
  purpose TEXT NOT NULL,
  input_tokens INT NOT NULL DEFAULT 0,
  output_tokens INT NOT NULL DEFAULT 0,
  cost_usd DOUBLE PRECISION NOT NULL DEFAULT 0
);

-- Things the agent looked up, with where each came from.
CREATE TABLE IF NOT EXISTS lookups (
  id SERIAL PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  what TEXT NOT NULL,
  value TEXT NOT NULL,
  source_title TEXT NOT NULL,
  source_url TEXT NOT NULL,
  checked_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS wake_events (
  id SERIAL PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  at TIMESTAMPTZ NOT NULL,
  reason TEXT NOT NULL
);

-- "The bank needs a US phone number": one job waiting on another thing.
CREATE TABLE IF NOT EXISTS dependencies (
  id SERIAL PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  job_id TEXT REFERENCES jobs(id) ON DELETE CASCADE,
  needs TEXT NOT NULL,
  needed_for TEXT NOT NULL,
  source TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL
);
`;

export const SCHEMA: string[] = [CORE_SCHEMA, LINK_SCHEMA, DEADLINE_SCHEMA, PROACTIVE_SCHEMA, VISA_SCHEMA, SIM_SCHEMA, BANK_SCHEMA];

/**
 * Changes by itself whenever any table above changes, so nobody has to remember to bump it.
 * A local database with a different version is rebuilt from scratch (it only ever holds simulated data tonight).
 */
export const SCHEMA_VERSION = createHash('sha256').update(SCHEMA.join('\n')).digest('hex').slice(0, 16);
