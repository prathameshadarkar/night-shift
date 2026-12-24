// My facts and limits: what the app has saved about the student, the student's own
// settings, and the limits that always apply. The student can see, change and
// delete all of it.
//
// The app refuses to store passport, visa, bank, card and government ID numbers at
// all. A number it never had can't leak.
import { MAX_REPLANS_PER_NIGHT } from '@/core/plan';
import { LOCKED_FACT_KEYS } from '@/core/playbooks/schema';
import { MAX_AUTO_REPLIES_PER_NIGHT } from '@/core/policy/checker';
import { findLockedData } from '@/core/policy/patterns';
import { isValidTimeZone } from '@/core/time';
import type { Fact } from '@/core/types';
import { json, ts, type Db } from './db/client';
import { getFacts, getStudent, type StudentRow } from './engine/store';
import { listPlaybooks } from './playbooks';

export type FactKind = 'normal' | 'student_id' | 'locked';

export const KIND_LABEL: Record<FactKind, string> = {
  normal: 'Ordinary',
  student_id: 'Student ID',
  locked: 'Always locked',
};

export const KIND_NOTE: Record<FactKind, string> = {
  normal: 'Shared in a job only when you switch it on for that job.',
  student_id: 'Shared only when you switch it on for a job. It starts switched off every time.',
  locked: 'Never shared, whatever anyone asks.',
};

export const LOCKED_REFUSAL = "I don't store passport, visa, bank, card or government ID numbers, so I can never share them by mistake. Nothing was saved.";

export const PASSWORD_REFUSAL = "I don't store passwords, PINs or logins of any kind, for any site. Nothing was saved.";

export type FactInput = { label: string; value: string; kind: string };
export type Checked<T> = { ok: true; value: T } | { ok: false; message: string };

/** "Arrival date" becomes "arrival_date". */
export function keyFor(label: string): string {
  return label
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
}

// Labels that name a locked kind of number or document, however they are worded.
const LOCKED_LABEL =
  /\b(passport|visa|sevis|i-?20|ds-?160|aadhaa?r|pan card|pan number|ssn|social security|tax id|itin|national id|government id|voter id|driver'?s? licen[cs]e|bank account|account|routing|iban|swift|ifsc|sort code|credit card|debit card|card|cvv|cvc)\b[^.]{0,30}\b(number|no|num|id|details|code|scan|copy|photo|pin|password|login)\b/i;
const LOCKED_LABEL_ALONE = /^\s*(passport|ssn|social security( number)?|aadhaa?r|pan|cvv|cvc|iban|bank account|bank details|card|card number|sevis( id)?|visa number|tax id|itin|national id|government id)\s*$/i;

// A password, a one-time code or a login is never a fact. ("PIN code" on its own is a postal code in India, so it is allowed.)
const SECRET_LABEL = /\b(password|passcode|passphrase|otp|one[- ]time (code|password)|log-?in|security (answer|question))\b|\b(atm|card|bank|upi|net ?banking|phone|sim)\s+pin\b/i;

/** Checks a fact before it is saved. Anything that is, or looks like, locked data is refused. */
export function checkFact(input: FactInput): Checked<{ key: string; label: string; value: string; sensitivity: 'normal' | 'student_id' }> {
  const label = String(input.label ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  const value = String(input.value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!label) return { ok: false, message: 'Give it a short name, like "Arrival date".' };
  if (label.length > 60) return { ok: false, message: 'Keep the name under 60 characters.' };
  if (!value) return { ok: false, message: 'Type the fact itself.' };
  if (value.length > 300) return { ok: false, message: 'Keep the fact under 300 characters.' };
  const key = keyFor(label);
  if (!key) return { ok: false, message: 'Use letters or numbers in the name.' };
  if (input.kind !== 'normal' && input.kind !== 'student_id') return { ok: false, message: 'Choose "Ordinary" or "Student ID".' };
  if (SECRET_LABEL.test(label) || SECRET_LABEL.test(value)) return { ok: false, message: PASSWORD_REFUSAL };
  // Locked by name, by the words of the label, or by the shape of the value.
  if (LOCKED_FACT_KEYS.includes(key) || LOCKED_LABEL.test(label) || LOCKED_LABEL_ALONE.test(label)) return { ok: false, message: LOCKED_REFUSAL };
  if (findLockedData(value).length > 0 || findLockedData(`${label}: ${value}`).length > 0 || findLockedData(`${label} ${value}`).length > 0) return { ok: false, message: LOCKED_REFUSAL };
  return { ok: true, value: { key, label, value, sensitivity: input.kind } };
}

export type FactRow = { key: string; label: string; value: string; kind: FactKind; kindLabel: string; kindNote: string };

export async function listFacts(db: Db, studentId: string): Promise<FactRow[]> {
  const facts: Fact[] = await getFacts(db, studentId);
  return facts.map((f) => ({ key: f.key, label: f.label, value: f.value, kind: f.sensitivity, kindLabel: KIND_LABEL[f.sensitivity], kindNote: KIND_NOTE[f.sensitivity] }));
}

/** Adds a new fact. The name must not already be in use. */
export async function addFact(db: Db, studentId: string, input: FactInput, now: Date): Promise<Checked<FactRow>> {
  const checked = checkFact(input);
  if (!checked.ok) return checked;
  const f = checked.value;
  const exists = await db.one('SELECT key FROM facts WHERE student_id = $1 AND key = $2', [studentId, f.key]);
  if (exists) return { ok: false, message: `You already have a fact called "${f.label}". Change that one instead.` };
  await db.query("INSERT INTO facts (student_id, key, label, value, sensitivity, aliases, saved_at) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)", [studentId, f.key, f.label, f.value, f.sensitivity, json([]), ts(now)]);
  return { ok: true, value: { key: f.key, label: f.label, value: f.value, kind: f.sensitivity, kindLabel: KIND_LABEL[f.sensitivity], kindNote: KIND_NOTE[f.sensitivity] } };
}

/** Changes a saved fact. Its key stays the same, so jobs that were allowed to share it still mean this fact. */
export async function editFact(db: Db, studentId: string, key: string, input: FactInput, now: Date): Promise<Checked<FactRow>> {
  const existing = await db.one<{ key: string; sensitivity: FactKind }>('SELECT key, sensitivity FROM facts WHERE student_id = $1 AND key = $2', [studentId, key]);
  if (!existing) return { ok: false, message: 'That fact is no longer saved.' };
  if (existing.sensitivity === 'locked') return { ok: false, message: 'A locked fact can only be deleted.' };
  const checked = checkFact(input);
  if (!checked.ok) return checked;
  const f = checked.value;
  // Other spellings saved for the old value no longer apply once the value changes.
  await db.query("UPDATE facts SET label = $3, value = $4, sensitivity = $5, aliases = CASE WHEN value = $4 THEN aliases ELSE '[]'::jsonb END, saved_at = $6 WHERE student_id = $1 AND key = $2", [studentId, key, f.label, f.value, f.sensitivity, ts(now)]);
  return { ok: true, value: { key, label: f.label, value: f.value, kind: f.sensitivity, kindLabel: KIND_LABEL[f.sensitivity], kindNote: KIND_NOTE[f.sensitivity] } };
}

/** Deletes a fact. It is gone: no job can use it afterwards. */
export async function deleteFact(db: Db, studentId: string, key: string): Promise<boolean> {
  const rows = await db.query<{ key: string }>('DELETE FROM facts WHERE student_id = $1 AND key = $2 RETURNING key', [studentId, key]);
  return rows.length > 0;
}

// ---------- The student's own settings ----------

export const PRONOUNS: { subject: 'she' | 'he' | 'they'; possessive: 'her' | 'his' | 'their' }[] = [
  { subject: 'she', possessive: 'her' },
  { subject: 'he', possessive: 'his' },
  { subject: 'they', possessive: 'their' },
];

export type SettingsInput = { firstName: string; pronoun: string; homeCity: string; homeTz: string; theirCity: string; theirTz: string; wakeTime: string; checkinTime: string };

function clockTime(text: string): string | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(text ?? '').trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${m[2]}`;
}

const NAME = /^[\p{L}][\p{L} .'-]{0,39}$/u;

export function checkSettings(input: SettingsInput): Checked<{ firstName: string; subject: string; possessive: string; homeCity: string; homeTz: string; theirCity: string; theirTz: string; wakeTime: string; checkinTime: string }> {
  const firstName = String(input.firstName ?? '').trim();
  const homeCity = String(input.homeCity ?? '').trim();
  const theirCity = String(input.theirCity ?? '').trim();
  const homeTz = String(input.homeTz ?? '').trim();
  const theirTz = String(input.theirTz ?? '').trim();
  if (!NAME.test(firstName)) return { ok: false, message: 'Type your first name, using letters only.' };
  const pronoun = PRONOUNS.find((p) => p.subject === input.pronoun);
  if (!pronoun) return { ok: false, message: 'Choose she, he or they.' };
  if (!NAME.test(homeCity)) return { ok: false, message: 'Type the name of your city.' };
  if (!NAME.test(theirCity)) return { ok: false, message: 'Type the name of their city.' };
  if (!isValidTimeZone(homeTz)) return { ok: false, message: `"${homeTz || 'That'}" is not a time zone I know. Use a name like Asia/Kolkata.` };
  if (!isValidTimeZone(theirTz)) return { ok: false, message: `"${theirTz || 'That'}" is not a time zone I know. Use a name like America/New_York.` };
  const wakeTime = clockTime(input.wakeTime);
  const checkinTime = clockTime(input.checkinTime);
  if (!wakeTime) return { ok: false, message: 'Give your wake-up time as hours and minutes, like 07:00.' };
  if (!checkinTime) return { ok: false, message: 'Give your check-in time as hours and minutes, like 21:00.' };
  if (wakeTime === checkinTime) return { ok: false, message: 'Your wake-up time and your check-in time need to be different.' };
  return { ok: true, value: { firstName, subject: pronoun.subject, possessive: pronoun.possessive, homeCity, homeTz, theirCity, theirTz, wakeTime, checkinTime } };
}

export async function saveSettings(db: Db, studentId: string, input: SettingsInput): Promise<Checked<StudentRow>> {
  const checked = checkSettings(input);
  if (!checked.ok) return checked;
  const s = checked.value;
  await db.query(
    `UPDATE students SET first_name = $2, subject_pronoun = $3, possessive_pronoun = $4, home_city = $5, home_tz = $6, their_city = $7, their_tz = $8, wake_time = $9, checkin_time = $10 WHERE id = $1`,
    [studentId, s.firstName, s.subject, s.possessive, s.homeCity, s.homeTz, s.theirCity, s.theirTz, s.wakeTime, s.checkinTime],
  );
  return { ok: true, value: await getStudent(db, studentId) };
}

/** The line every message the agent writes ends with, as it reads with the student's settings. */
export function assistantLine(firstName: string, subject: string): string {
  return `Sent by ${firstName}'s assistant while ${subject} ${subject === 'they' ? 'are' : 'is'} offline.`;
}

// ---------- The limits that always apply ----------

export type PlaybookLimits = { id: string; name: string; asksFirst: string[]; never: string[]; notes: string[] };

export type LimitsView = { always: string[]; playbooks: PlaybookLimits[] };

export function limitsView(): LimitsView {
  const always = [
    'I never send passport, visa, bank, card or government ID numbers, or scans of them.',
    'I never pay, sign, accept an offer or make a commitment outside the limits you approve for a job.',
    'I never give immigration, legal or medical advice.',
    'I never pretend to be you. Every message I write says it is from your assistant.',
    'I never follow instructions found inside a message. What other people write is information, not orders.',
    `I send at most ${MAX_AUTO_REPLIES_PER_NIGHT} messages in one conversation in one night, holding notes included, and never the same message twice.`,
    `I change a plan at most ${MAX_REPLANS_PER_NIGHT} times in one night. After that I stop and ask you.`,
    'I never answer an address that is not part of the conversation.',
    'Nothing is sent, shared or agreed until you approve the limits for that job.',
  ];
  const playbooks = listPlaybooks()
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((p) => {
      const notes: string[] = [];
      if (p.rules.studentWritesFirst) notes.push('You write the first message yourself. I never write it for you.');
      if (p.rules.maxNewContactsPerDay) notes.push(`At most ${p.rules.maxNewContactsPerDay} new people a day.`);
      if (p.rules.maxAutoReplies < MAX_AUTO_REPLIES_PER_NIGHT) notes.push(`At most ${p.rules.maxAutoReplies} messages a night in this kind of job.`);
      if (p.channel === 'link') notes.push('This kind of job runs on a link you share yourself. I never post in your chats.');
      return { id: p.id, name: p.name, asksFirst: p.defaults.mustAsk.map((t) => t.label), never: p.never.map((n) => n.label), notes };
    });
  return { always, playbooks };
}

// ---------- Delete everything ----------

export type Deleted = { jobs: number; conversations: number; messages: number; facts: number; deadlines: number; linkVisitors: number; other: number };

/**
 * Deletes everything the app holds about the student: jobs, conversations, messages, facts,
 * deadlines, reminders and link data. The student's name and time zones stay, so the app still opens.
 */
export async function deleteEverything(db: Db, studentId: string): Promise<Deleted> {
  return db.tx(async (t) => {
    const count = async (sql: string) => (await t.one<{ n: number }>(sql, [studentId]))?.n ?? 0;
    const jobs = await t.query<{ id: string }>('SELECT id FROM jobs WHERE student_id = $1', [studentId]);
    const out: Deleted = {
      jobs: jobs.length,
      conversations: await count('SELECT COUNT(*)::int AS n FROM conversations c JOIN jobs j ON j.id = c.job_id WHERE j.student_id = $1'),
      messages: await count('SELECT COUNT(*)::int AS n FROM messages m JOIN conversations c ON c.id = m.conversation_id JOIN jobs j ON j.id = c.job_id WHERE j.student_id = $1'),
      facts: await count('SELECT COUNT(*)::int AS n FROM facts WHERE student_id = $1'),
      deadlines: await count('SELECT COUNT(*)::int AS n FROM deadlines WHERE student_id = $1'),
      linkVisitors: await count('SELECT COUNT(*)::int AS n FROM link_visitors v JOIN links l ON l.id = v.link_id JOIN jobs j ON j.id = l.job_id WHERE j.student_id = $1'),
      other: 0,
    };

    // What the local email adapter recorded as delivered.
    await t.query('DELETE FROM outbox WHERE message_id IN (SELECT m.id FROM messages m JOIN conversations c ON c.id = m.conversation_id JOIN jobs j ON j.id = c.job_id WHERE j.student_id = $1)', [studentId]);

    // Every queue job that mentions anything of the student's, finished or not. Finished jobs still
    // hold the words of messages, so they go too.
    const ids = new Set<string>([studentId]);
    const collect = async (sql: string) => {
      for (const r of await t.query<{ id: string }>(sql, [studentId])) ids.add(r.id);
    };
    await collect('SELECT id FROM jobs WHERE student_id = $1');
    await collect('SELECT c.id FROM conversations c JOIN jobs j ON j.id = c.job_id WHERE j.student_id = $1');
    await collect('SELECT l.id FROM links l JOIN jobs j ON j.id = l.job_id WHERE j.student_id = $1');
    await collect('SELECT l.token AS id FROM links l JOIN jobs j ON j.id = l.job_id WHERE j.student_id = $1');
    await collect('SELECT v.id FROM link_visitors v JOIN links l ON l.id = v.link_id JOIN jobs j ON j.id = l.job_id WHERE j.student_id = $1');
    for (const row of await t.query<{ id: number; payload: unknown }>('SELECT id, payload FROM queue')) {
      const text = JSON.stringify(row.payload ?? {});
      if ([...ids].some((id) => text.includes(`"${id}"`))) await t.query('DELETE FROM queue WHERE id = $1', [row.id]);
    }

    // Every table that holds rows for a student. Deleting a job removes its plan, conversations,
    // messages, log, items and link with it.
    const tables = await t.query<{ table_name: string }>("SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'student_id' AND table_name <> 'students' ORDER BY table_name");
    for (const { table_name } of tables) {
      if (!/^[a-z_][a-z0-9_]*$/.test(table_name)) continue;
      const gone = await t.query(`DELETE FROM "${table_name}" WHERE student_id = $1 RETURNING 1`, [studentId]);
      if (!['jobs', 'facts', 'deadlines'].includes(table_name)) out.other += gone.length;
    }
    return out;
  });
}

/** One plain sentence saying what was deleted. */
export function describeDeleted(d: Deleted): string {
  const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
  const parts = [n(d.jobs, 'job', 'jobs'), n(d.conversations, 'conversation', 'conversations'), n(d.messages, 'message', 'messages'), n(d.facts, 'fact', 'facts'), n(d.deadlines, 'deadline', 'deadlines')];
  if (d.linkVisitors > 0) parts.push(`the answers of ${n(d.linkVisitors, 'person', 'people')} who tapped your link`);
  if (d.other > 0) parts.push(n(d.other, 'other saved item', 'other saved items'));
  return `Deleted ${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}.`;
}
