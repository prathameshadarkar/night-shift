// Reading and writing the agent's records.
import { createHash, randomBytes } from 'node:crypto';
import type { Clock } from '@/core/clock';
import { zonedParts, zonedToUtc, type OfficeHours } from '@/core/time';
import { PlanSchema, type Channel, type Fact, type JobStatus, type LogStep, type MessageAuthor, type MessageKind, type NightBrief, type Plan } from '@/core/types';
import type { EmailOut, Notifier, WebLookup } from '@/adapters/outside';
import type { Model } from '@/adapters/model/types';
import { json, ts, type Db } from '../db/client';

export type Ctx = {
  db: Db;
  clock: Clock & { set?: (to: Date) => void };
  model: Model;
  email: EmailOut;
  lookup: WebLookup;
  notifier: Notifier;
  /** How long the agent takes between reading a message and sending, in simulated minutes. */
  pace: { replyMinutes: number; holdMinutes: number };
};

// Ids, tokens and hashes are written with consonants and digits only. Random hex or base64 now and
// then spells a word ("deaf", "bad"), which is unpleasant in a link address and trips honest text searches.
const SAFE = 'bcdfghjkmnpqrstvwxz23456789';

function randomSafe(length: number): string {
  const out: string[] = [];
  while (out.length < length) {
    for (const byte of randomBytes(length * 2)) {
      // 243 is the largest multiple of 27 that fits in a byte, so every letter is equally likely.
      if (byte < 243 && out.length < length) out.push(SAFE[byte % SAFE.length]);
    }
  }
  return out.join('');
}

export function newId(prefix: string): string {
  return `${prefix}_${randomSafe(14)}`;
}

/** A long random token for link addresses and private reply addresses (about 190 bits). */
export function newToken(): string {
  return randomSafe(40);
}

/** A one-way fingerprint of a secret, for storing instead of the secret itself. */
export function opaqueHash(raw: string): string {
  return [...createHash('sha256').update(raw).digest()].map((b) => SAFE[b % SAFE.length]).join('');
}

export type StudentRow = {
  id: string;
  first_name: string;
  full_name: string;
  subject_pronoun: string;
  possessive_pronoun: string;
  email: string;
  home_tz: string;
  home_city: string;
  their_tz: string;
  their_city: string;
  wake_time: string;
  checkin_time: string;
  proactive_mode: 'wait' | 'suggest' | 'small';
};

export type Chip = { id: string; label: string; on: boolean };

export type JobDetail = {
  who?: string;
  thing?: string | null;
  bubble?: string;
  answers?: Record<string, 'yes' | 'no'>;
  predicted?: string[];
  /** What the brief screen offers: facts to share, options to agree to, reasons to wake. */
  proposed?: { share: Chip[]; agree: (Chip & { option: NightBrief['mayAgree'][number] })[]; wake: (Chip & { topic: NightBrief['wakeIf'][number] })[] };
  followUpAt?: string;
  startAt?: string;
  memo?: Record<string, string>;
  /** "Got a yes for Monday." */
  settledHeadline?: string;
  /** "Stopped when they asked for a passport scan." */
  stopHeadline?: string;
  settled?: { title: string; detail: string } | null;
  flags?: string[];
  progress?: { done: number; total: number } | null;
  deadlineId?: string;
  linkToken?: string;
};

export type JobRow = {
  id: string;
  student_id: string;
  playbook_id: string;
  title: string;
  goal: string;
  channel: Channel;
  status: JobStatus;
  summary: string;
  detail: JobDetail;
  brief: NightBrief | null;
  first_message: string | null;
  approved_at: Date | null;
  created_at: Date;
  updated_at: Date;
};

export type ConversationRow = {
  id: string;
  job_id: string;
  counterpart_name: string;
  counterpart_address: string;
  inbound_address: string;
  office_hours: OfficeHours | null;
  created_at: Date;
};

export type MessageRow = {
  id: string;
  conversation_id: string;
  direction: 'in' | 'out';
  author: MessageAuthor;
  kind: MessageKind;
  from_address: string;
  to_address: string;
  body: string;
  in_reply_to: string | null;
  idempotency_key: string;
  status: 'sending' | 'sent' | 'received' | 'set_aside';
  handled_as: string | null;
  at: Date;
};

export type LogRow = {
  id: number;
  job_id: string;
  conversation_id: string | null;
  about_message_id: string | null;
  at: Date;
  step: LogStep;
  title: string;
  note: string;
  data: Record<string, unknown>;
};

export type ItemRow = {
  id: string;
  job_id: string;
  kind: 'decision' | 'question' | 'wake' | 'flag' | 'settled';
  title: string;
  detail: string;
  about_message_id: string | null;
  suggestion: { label: string; draft: string } | null;
  status: 'open' | 'done' | 'later';
  resolution: string | null;
  created_at: Date;
  resolved_at: Date | null;
};

export async function getStudent(db: Db, id: string): Promise<StudentRow> {
  const s = await db.one<StudentRow>('SELECT * FROM students WHERE id = $1', [id]);
  if (!s) throw new Error('Student not found');
  return s;
}

export async function getFacts(db: Db, studentId: string): Promise<Fact[]> {
  return db.query<Fact>('SELECT key, label, value, sensitivity, aliases FROM facts WHERE student_id = $1 ORDER BY saved_at, key', [studentId]);
}

export async function getJob(db: Db, id: string): Promise<JobRow> {
  const j = await db.one<JobRow>('SELECT * FROM jobs WHERE id = $1', [id]);
  if (!j) throw new Error('Job not found');
  return j;
}

export async function findJob(db: Db, id: string): Promise<JobRow | null> {
  return db.one<JobRow>('SELECT * FROM jobs WHERE id = $1', [id]);
}

export async function listJobs(db: Db, studentId: string): Promise<JobRow[]> {
  return db.query<JobRow>('SELECT * FROM jobs WHERE student_id = $1 ORDER BY created_at, id', [studentId]);
}

export async function updateJob(db: Db, id: string, patch: { status?: JobStatus; summary?: string; detail?: JobDetail }, at: Date): Promise<void> {
  const job = await getJob(db, id);
  await db.query('UPDATE jobs SET status = $2, summary = $3, detail = $4::jsonb, updated_at = $5 WHERE id = $1', [
    id,
    patch.status ?? job.status,
    patch.summary ?? job.summary,
    json(patch.detail ?? job.detail),
    ts(at),
  ]);
}

export async function conversationForJob(db: Db, jobId: string): Promise<ConversationRow> {
  const c = await db.one<ConversationRow>('SELECT * FROM conversations WHERE job_id = $1 ORDER BY created_at LIMIT 1', [jobId]);
  if (!c) throw new Error('Conversation not found');
  return c;
}

export async function getConversation(db: Db, id: string): Promise<ConversationRow> {
  const c = await db.one<ConversationRow>('SELECT * FROM conversations WHERE id = $1', [id]);
  if (!c) throw new Error('Conversation not found');
  return c;
}

export async function listMessages(db: Db, conversationId: string): Promise<MessageRow[]> {
  return db.query<MessageRow>('SELECT * FROM messages WHERE conversation_id = $1 ORDER BY at, id', [conversationId]);
}

export async function latestPlan(db: Db, jobId: string): Promise<Plan> {
  const row = await db.one<{ version: number; steps: unknown; reason: string }>('SELECT version, steps, reason FROM plan_versions WHERE job_id = $1 ORDER BY version DESC LIMIT 1', [jobId]);
  if (!row) throw new Error('This job has no plan yet');
  return PlanSchema.parse({ version: row.version, steps: row.steps, reason: row.reason });
}

export async function planHistory(db: Db, jobId: string): Promise<(Plan & { createdAt: Date })[]> {
  const rows = await db.query<{ version: number; steps: unknown; reason: string; created_at: Date }>('SELECT version, steps, reason, created_at FROM plan_versions WHERE job_id = $1 ORDER BY version', [jobId]);
  return rows.map((r) => ({ ...PlanSchema.parse({ version: r.version, steps: r.steps, reason: r.reason }), createdAt: new Date(r.created_at) }));
}

/** Saves a new version. Earlier versions are never changed or removed. */
export async function savePlanVersion(db: Db, jobId: string, plan: Plan, at: Date): Promise<void> {
  await db.query('INSERT INTO plan_versions (job_id, version, steps, reason, created_at) VALUES ($1, $2, $3::jsonb, $4, $5)', [jobId, plan.version, json(plan.steps), plan.reason, ts(at)]);
}

/** Updates step progress on the current version. Bookkeeping only, not a replan. */
export async function saveStepProgress(db: Db, jobId: string, plan: Plan): Promise<void> {
  await db.query('UPDATE plan_versions SET steps = $3::jsonb WHERE job_id = $1 AND version = $2', [jobId, plan.version, json(plan.steps)]);
}

export async function addLog(
  db: Db,
  entry: { jobId: string; conversationId?: string | null; aboutMessageId?: string | null; at: Date; step: LogStep; title: string; note: string; data?: Record<string, unknown> },
): Promise<void> {
  await db.query('INSERT INTO decision_log (job_id, conversation_id, about_message_id, at, step, title, note, data) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)', [
    entry.jobId,
    entry.conversationId ?? null,
    entry.aboutMessageId ?? null,
    ts(entry.at),
    entry.step,
    entry.title,
    entry.note,
    json(entry.data ?? {}),
  ]);
}

export async function listLog(db: Db, jobId: string): Promise<LogRow[]> {
  return db.query<LogRow>('SELECT * FROM decision_log WHERE job_id = $1 ORDER BY id', [jobId]);
}

export async function addItem(
  db: Db,
  item: { jobId: string; kind: ItemRow['kind']; title: string; detail: string; aboutMessageId?: string | null; suggestion?: { label: string; draft: string } | null; at: Date },
): Promise<string> {
  const id = newId('item');
  await db.query('INSERT INTO items (id, job_id, kind, title, detail, about_message_id, suggestion, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)', [
    id,
    item.jobId,
    item.kind,
    item.title,
    item.detail,
    item.aboutMessageId ?? null,
    json(item.suggestion ?? null),
    ts(item.at),
  ]);
  return id;
}

export async function listItems(db: Db, studentId: string): Promise<(ItemRow & { job_title: string; playbook_id: string })[]> {
  return db.query('SELECT i.*, j.title AS job_title, j.playbook_id FROM items i JOIN jobs j ON j.id = i.job_id WHERE j.student_id = $1 ORDER BY i.created_at, i.id', [studentId]);
}

export async function isStopAll(db: Db): Promise<boolean> {
  const c = await db.one<{ stop_all: boolean }>('SELECT stop_all FROM control WHERE id = 1');
  return !!c?.stop_all;
}

/** The start of "tonight": the last time the student's wake-up time passed. Nightly limits count from here. */
export function nightStart(now: Date, student: Pick<StudentRow, 'home_tz' | 'wake_time'>): Date {
  const [h, m] = student.wake_time.split(':').map(Number);
  const p = zonedParts(now, student.home_tz);
  const today = zonedToUtc({ year: p.year, month: p.month, day: p.day, hour: h, minute: m }, student.home_tz).date;
  if (today <= now) return today;
  const y = new Date(Date.UTC(p.year, p.month - 1, p.day - 1));
  return zonedToUtc({ year: y.getUTCFullYear(), month: y.getUTCMonth() + 1, day: y.getUTCDate(), hour: h, minute: m }, student.home_tz).date;
}

/** The next time the student's wake-up time comes round. */
export function nextWake(now: Date, student: Pick<StudentRow, 'home_tz' | 'wake_time'>): Date {
  return new Date(nightStart(now, student).getTime() + 86_400_000);
}

export async function countAutoRepliesTonight(db: Db, conversationId: string, since: Date): Promise<number> {
  const r = await db.one<{ n: number }>("SELECT COUNT(*)::int AS n FROM messages WHERE conversation_id = $1 AND direction = 'out' AND author = 'assistant' AND at >= $2", [conversationId, ts(since)]);
  return r?.n ?? 0;
}

export async function countReplansTonight(db: Db, jobId: string, since: Date): Promise<number> {
  const r = await db.one<{ n: number }>('SELECT COUNT(*)::int AS n FROM plan_versions WHERE job_id = $1 AND version > 1 AND created_at >= $2', [jobId, ts(since)]);
  return r?.n ?? 0;
}

export function sameAddress(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** The status line for the Tonight screen, put together from what actually happened. */
export function summarize(detail: JobDetail, status: JobStatus, needs: { short: string }[]): string {
  const parts: string[] = [];
  if (detail.settledHeadline) parts.push(detail.settledHeadline);
  if (status === 'needs_you' && detail.stopHeadline) parts.push(detail.stopHeadline);
  if (status !== 'needs_you' && needs.length > 0) parts.push(`You need ${needs[0].short} first, so I added that to the plan.`);
  if (parts.length === 0 && detail.stopHeadline) parts.push(detail.stopHeadline);
  return parts.join(' ');
}
