// Deadlines and their reminders. All time conversion here is plain code.
import { checkAgainstEmail, FoundSchema, ScriptedDeadlineReader, type DeadlineReader, type Found } from '@/adapters/deadlines';
import { ClaudeDeadlineReader, ClaudeModel } from '@/adapters/model/claude';
import type { Model } from '@/adapters/model/types';
import { inBothZones, QUESTION, resolveDeadline, workBackwards, type Answers } from '@/core/deadlines';
import { countdown, formatDayTime, formatLongDay, formatMonthDay, formatWeekday, zonedParts, zonedToUtc } from '@/core/time';
import { json, ts, type Db } from './db/client';
import { addLog, getStudent, newId, type Ctx, type JobRow, type StudentRow } from './engine/store';
import { listPlaybooks } from './playbooks';
import { TILES, usualHours } from './proactive';

export type DeadlineRow = {
  id: string;
  student_id: string;
  title: string;
  due_at: Date;
  source_tz: string;
  source_sentence: string;
  needs_answer_from: string | null;
  playbook_id: string | null;
  job_id: string | null;
  confirmed_at: Date;
  created_at: Date;
};

export type ReminderRow = { id: string; student_id: string; title: string; remind_at: Date; about: string; deadline_id: string | null; moved_note: string | null; created_by: string; created_at: Date };

/** 9 AM in the student's own time on the calendar day before the deadline falls due where it was set. */
export function reminderTime(dueAt: Date, sourceTz: string, homeTz: string): Date {
  const p = zonedParts(dueAt, sourceTz);
  const dayBefore = new Date(Date.UTC(p.year, p.month - 1, p.day - 1));
  return zonedToUtc({ year: dayBefore.getUTCFullYear(), month: dayBefore.getUTCMonth() + 1, day: dayBefore.getUTCDate(), hour: 9, minute: 0 }, homeTz).date;
}

/** Saves a deadline the student has confirmed against its source sentence, with a reminder the day before. */
export async function addConfirmedDeadline(
  db: Db,
  input: { studentId: string; title: string; dueAt: Date; sourceTz: string; sourceSentence: string; needsAnswerFrom?: string | null; playbookId?: string | null; now: Date },
): Promise<string> {
  const student = await getStudent(db, input.studentId);
  const id = newId('dl');
  await db.query(
    `INSERT INTO deadlines (id, student_id, title, due_at, source_tz, source_sentence, needs_answer_from, playbook_id, confirmed_at, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)`,
    [id, input.studentId, input.title, ts(input.dueAt), input.sourceTz, input.sourceSentence, input.needsAnswerFrom ?? null, input.playbookId ?? null, ts(input.now)],
  );
  await db.query('INSERT INTO reminders (id, student_id, title, remind_at, about, deadline_id, created_by, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [
    newId('rem'),
    input.studentId,
    `${input.title} reminder`,
    ts(reminderTime(input.dueAt, input.sourceTz, student.home_tz)),
    `Due ${formatLongDay(input.dueAt, input.sourceTz)}`,
    id,
    'agent',
    ts(input.now),
  ]);
  return id;
}

export async function listDeadlines(db: Db, studentId: string): Promise<DeadlineRow[]> {
  return db.query<DeadlineRow>('SELECT * FROM deadlines WHERE student_id = $1 ORDER BY due_at, id', [studentId]);
}

export async function listReminders(db: Db, studentId: string): Promise<ReminderRow[]> {
  return db.query<ReminderRow>('SELECT * FROM reminders WHERE student_id = $1 ORDER BY remind_at, id', [studentId]);
}

/**
 * The other side agreed to a new day. Move the deadline this job came from to that day
 * (same time of day, in the zone the deadline was set in) and move its reminder with it.
 * This is part of the plan the student approved ("Yes: move your deadline and set a reminder").
 */
export async function moveDeadlineForJob(ctx: Ctx, job: JobRow, isoDate: string): Promise<void> {
  const { db } = ctx;
  const id = job.detail.deadlineId;
  if (!id) return;
  const d = await db.one<DeadlineRow>('SELECT * FROM deadlines WHERE id = $1 AND student_id = $2', [id, job.student_id]);
  if (!d) return;
  const student = await getStudent(db, job.student_id);
  const was = zonedParts(new Date(d.due_at), d.source_tz);
  const [year, month, day] = isoDate.split('-').map(Number);
  const due = zonedToUtc({ year, month, day, hour: was.hour, minute: was.minute }, d.source_tz).date;
  if (due.getTime() === new Date(d.due_at).getTime()) return;
  const now = ctx.clock.now();
  await db.query('UPDATE deadlines SET due_at = $2 WHERE id = $1', [id, ts(due)]);
  const remindAt = reminderTime(due, d.source_tz, student.home_tz);
  const weekday = formatWeekday(remindAt, student.home_tz);
  const note = `Moved to ${weekday} along with your deadline, as you approved.`;
  await db.query('UPDATE reminders SET remind_at = $2, about = $3, moved_note = $4 WHERE deadline_id = $1', [id, ts(remindAt), `Due ${formatLongDay(due, d.source_tz)}`, note]);
  await db.query('INSERT INTO suggestions (id, student_id, kind, bucket, title, why, detail, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)', [
    newId('sug'),
    job.student_id,
    'reminder_moved',
    'handled',
    `${d.title} reminder`,
    note,
    json({ deadlineId: id, playbookId: d.playbook_id, jobId: job.id }),
    ts(now),
  ]);
  await addLog(db, { jobId: job.id, at: now, step: 'plan', title: 'Moved your deadline', note: `Now ${formatLongDay(due, d.source_tz)}. I moved your reminder to ${weekday}.`, data: { deadlineId: id } });
}

// ---------- Reading an email, confirming, changing and deleting (the Deadlines screen) ----------

/** Thrown with a plain sentence the screen can show. */
export class DeadlineError extends Error {}

/** The reader in use: the real model when there is a key, the scripted stand-in otherwise. */
export function deadlineReader(model: Model): DeadlineReader {
  return model instanceof ClaudeModel ? new ClaudeDeadlineReader(model) : new ScriptedDeadlineReader();
}

const MAX_EMAIL = 20_000;

/** Reads a pasted email. Saves nothing. Every find is checked against the email text before it is shown. */
export async function findDeadlines(reader: DeadlineReader, email: string): Promise<Found[]> {
  const text = String(email ?? '').slice(0, MAX_EMAIL);
  if (!text.trim()) throw new DeadlineError('Paste the email first.');
  const raw = await reader.read(text);
  const out: Found[] = [];
  for (const r of raw.slice(0, 12)) {
    const parsed = FoundSchema.safeParse(r);
    const checked = parsed.success ? checkAgainstEmail(parsed.data, text) : null;
    if (checked) out.push(checked);
  }
  return out;
}

/** The playbooks a deadline can be handed to, for "this needs an answer from someone first". */
export function askableOffices(): { id: string; name: string; who: string }[] {
  return listPlaybooks()
    .filter((p) => p.channel === 'email')
    .map((p) => ({ id: p.id, name: TILES[p.id]?.name ?? p.name, who: p.counterpart }));
}

/**
 * Saves a deadline. Only called when the student presses "Save this deadline" on a card that shows
 * the sentence. The find is checked against the email again here, the date is worked out by code,
 * and it is refused while anything is still unanswered.
 */
export async function confirmDeadline(
  db: Db,
  student: StudentRow,
  input: { email: string; found: unknown; answers: Answers; title: string; playbookId: string | null; now: Date },
): Promise<string> {
  const parsed = FoundSchema.safeParse(input.found);
  if (!parsed.success) throw new DeadlineError('That deadline could not be read. Find the deadlines again.');
  const found = checkAgainstEmail(parsed.data, String(input.email ?? '').slice(0, MAX_EMAIL));
  if (!found) throw new DeadlineError('That sentence is not in the email you pasted, so I did not save it.');
  const r = resolveDeadline(found, input.answers ?? {});
  if (r.needs.length > 0 || !r.dueAt || !r.zone) throw new DeadlineError(QUESTION[r.needs[0]] ?? 'Something about this date is still unanswered.');
  if (r.dueAt <= input.now) throw new DeadlineError('That date has already passed, so there is nothing to remind you about.');
  const title = String(input.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!title) throw new DeadlineError('Give it a short name first.');
  const office = input.playbookId ? askableOffices().find((o) => o.id === input.playbookId) : undefined;
  if (input.playbookId && !office) throw new DeadlineError('Pick who needs to answer from the list.');
  const same = await db.one('SELECT id FROM deadlines WHERE student_id = $1 AND title = $2 AND due_at = $3', [student.id, title, ts(r.dueAt)]);
  if (same) throw new DeadlineError('You already saved this one.');
  return addConfirmedDeadline(db, { studentId: student.id, title, dueAt: r.dueAt, sourceTz: r.zone, sourceSentence: found.sentence, needsAnswerFrom: office ? officeNamedIn(String(input.email), office.id) ?? office.who : null, playbookId: office?.id ?? null, now: input.now });
}

/** The office the email itself names ("housing office"), when it is one this playbook knows. */
function officeNamedIn(email: string, playbookId: string): string | null {
  const p = listPlaybooks().find((x) => x.id === playbookId);
  if (!p) return null;
  const lower = email.toLowerCase();
  const things = new Set(p.things.map((t) => t.toLowerCase()));
  const named = p.matchWords.map((w) => w.toLowerCase()).filter((w) => !things.has(w) && /\b(office|registrar|admissions|bursar|branch|bank|department|center|centre|services)\b/.test(w) && lower.includes(w));
  return named.sort((a, b) => b.length - a.length)[0] ?? null;
}

async function ownDeadline(db: Db, student: StudentRow, id: string): Promise<DeadlineRow> {
  const d = /^[A-Za-z0-9_-]{1,64}$/.test(String(id)) ? await db.one<DeadlineRow>('SELECT * FROM deadlines WHERE id = $1 AND student_id = $2', [id, student.id]) : null;
  if (!d) throw new DeadlineError('That deadline was not found.');
  return d;
}

async function moveReminder(db: Db, student: StudentRow, d: DeadlineRow, due: Date, note: string): Promise<string> {
  const remindAt = reminderTime(due, d.source_tz, student.home_tz);
  await db.query('UPDATE reminders SET remind_at = $2, about = $3, moved_note = $4 WHERE deadline_id = $1', [d.id, ts(remindAt), `Due ${formatLongDay(due, d.source_tz)}`, note]);
  return formatWeekday(remindAt, student.home_tz);
}

/**
 * The student changes a confirmed deadline's date by hand. What happens to its reminder follows the
 * setting she chose: "Small things" moves it with the deadline, "Suggest" leaves it and lets the
 * screen offer the move, "Wait for me" leaves it alone.
 */
export async function changeDeadlineDate(db: Db, student: StudentRow, id: string, to: { date: string; time: string }, now: Date): Promise<{ reminderMoved: boolean }> {
  const d = await ownDeadline(db, student, id);
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(to.date ?? ''));
  const tm = /^(\d{2}):(\d{2})$/.exec(String(to.time ?? ''));
  if (!dm || !tm) throw new DeadlineError('Pick a date and a time.');
  const local = { year: Number(dm[1]), month: Number(dm[2]), day: Number(dm[3]), hour: Number(tm[1]), minute: Number(tm[2]) };
  const check = new Date(Date.UTC(local.year, local.month - 1, local.day));
  if (check.getUTCMonth() !== local.month - 1 || check.getUTCDate() !== local.day || local.hour > 23 || local.minute > 59) throw new DeadlineError('That date does not exist.');
  const r = zonedToUtc(local, d.source_tz);
  if (r.kind === 'gap') throw new DeadlineError(QUESTION.no_such_time);
  if (r.kind === 'ambiguous') throw new DeadlineError('The clocks go back that night, so that time happens twice there. Pick a time outside that hour, or check with them.');
  if (r.date <= now) throw new DeadlineError('That date has already passed.');
  if (r.date.getTime() === new Date(d.due_at).getTime()) return { reminderMoved: false };
  await db.query('UPDATE deadlines SET due_at = $2 WHERE id = $1', [d.id, ts(r.date)]);
  if (student.proactive_mode !== 'small') return { reminderMoved: false };
  const weekday = await moveReminder(db, student, d, r.date, 'You changed the date, so I moved the reminder with it.');
  await db.query('INSERT INTO suggestions (id, student_id, kind, bucket, title, why, detail, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)', [
    newId('sug'),
    student.id,
    'reminder_moved',
    'handled',
    `${d.title} reminder`,
    `Moved to ${weekday} when you changed the deadline.`,
    json({ deadlineId: d.id, playbookId: d.playbook_id }),
    ts(now),
  ]);
  return { reminderMoved: true };
}

/** "Move the reminder too": the student accepts the offer made in "Suggest" mode. */
export async function moveReminderToMatch(db: Db, student: StudentRow, id: string): Promise<void> {
  const d = await ownDeadline(db, student, id);
  await moveReminder(db, student, d, new Date(d.due_at), 'Moved to match the new date, as you asked.');
}

export async function deleteDeadline(db: Db, student: StudentRow, id: string): Promise<void> {
  const d = await ownDeadline(db, student, id);
  await db.query('DELETE FROM reminders WHERE deadline_id = $1 AND student_id = $2', [d.id, student.id]);
  await db.query('DELETE FROM deadlines WHERE id = $1 AND student_id = $2', [d.id, student.id]);
}

export type DeadlineCard = {
  id: string;
  title: string;
  /** "Friday 5 PM New York = Saturday 2:30 AM Mumbai" */
  both: string;
  /** "in 2 days" */
  countdown: string;
  passed: boolean;
  sentence: string;
  /** For the change form: the date and time in the deadline's own zone. */
  local: { date: string; time: string; zone: string };
  reminder: { when: string; note: string | null; stale: boolean } | null;
  /** True when the screen should offer "Move the reminder too?". Only in "Suggest" mode. */
  offerReminderMove: boolean;
  job: { href: string; title: string } | null;
  /** One tap to hand it off, when it needs an answer from someone and no job exists yet. */
  handoff: { href: string; line: string; askTonight: boolean } | null;
};

/** What the Deadlines screen lists. */
export async function deadlineCards(db: Db, student: StudentRow, now: Date): Promise<DeadlineCard[]> {
  const rows = await listDeadlines(db, student.id);
  const reminders = await listReminders(db, student.id);
  const built = new Set(listPlaybooks().map((p) => p.id));
  const out: DeadlineCard[] = [];
  for (const d of rows) {
    const due = new Date(d.due_at);
    const p = zonedParts(due, d.source_tz);
    const rem = reminders.find((r) => r.deadline_id === d.id) ?? null;
    const stale = !!rem && new Date(rem.remind_at).getTime() !== reminderTime(due, d.source_tz, student.home_tz).getTime();
    const job = d.job_id ? await db.one<{ id: string; title: string; channel: string }>('SELECT id, title, channel FROM jobs WHERE id = $1 AND student_id = $2', [d.job_id, student.id]) : null;
    let handoff: DeadlineCard['handoff'] = null;
    if (!job && d.needs_answer_from && d.playbook_id && built.has(d.playbook_id) && due > now) {
      const advice = workBackwards(now, due, usualHours(student.their_tz), d.needs_answer_from);
      const goal = `Ask the ${d.needs_answer_from} about my ${d.title.toLowerCase()} deadline.`;
      handoff = { href: `/handoff?playbook=${encodeURIComponent(d.playbook_id)}&deadline=${encodeURIComponent(d.id)}&goal=${encodeURIComponent(goal)}`, line: advice.line, askTonight: advice.askTonight };
    }
    out.push({
      id: d.id,
      title: d.title,
      both: inBothZones(due, d.source_tz, student),
      countdown: countdown(now, due),
      passed: due <= now,
      sentence: d.source_sentence,
      local: { date: `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`, time: `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`, zone: d.source_tz },
      reminder: rem ? { when: `${formatDayTime(new Date(rem.remind_at), student.home_tz)}, ${formatMonthDay(new Date(rem.remind_at), student.home_tz)}`, note: rem.moved_note, stale } : null,
      offerReminderMove: stale && student.proactive_mode === 'suggest',
      job: job ? { href: job.channel === 'link' ? `/jobs/${job.id}/shortlist` : `/jobs/${job.id}`, title: job.title } : null,
      handoff,
    });
  }
  return out;
}
