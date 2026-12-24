// Deadlines and their reminders. All time conversion here is plain code.
import { formatLongDay, formatWeekday, zonedParts, zonedToUtc } from '@/core/time';
import { json, ts, type Db } from './db/client';
import { addLog, getStudent, newId, type Ctx, type JobRow } from './engine/store';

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
function reminderTime(dueAt: Date, sourceTz: string, homeTz: string): Date {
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
