// Date reminders for the visa steps: interview, document expiry, program start.
// The student types a day (and a time, if there is one) in the zone where it happens.
// Code does every conversion. Nothing is guessed.
import { findLockedData } from '@/core/policy/patterns';
import { countdown, formatClock, formatTime, MONTH_NAMES, WEEKDAY_NAMES, zonedParts, zonedToUtc } from '@/core/time';
import { ts, type Db } from '../db/client';
import { newId, type StudentRow } from '../engine/store';

export const DATE_KINDS = [
  { id: 'interview', label: 'Visa interview' },
  { id: 'document_expiry', label: 'Document expiry' },
  { id: 'program_start', label: 'Program start' },
] as const;

export type DateKind = (typeof DATE_KINDS)[number]['id'];

export type DateInput = { kind: string; date: string; time: string; zone: string; note: string };

export type CheckedDate = { kind: DateKind; onDate: string; atTime: string | null; tz: string; at: Date | null; note: string; warning: string | null };

type Zones = Pick<StudentRow, 'home_tz' | 'home_city' | 'their_tz' | 'their_city'>;

/** Checks a date before it is saved, and turns it into an instant when it has a time. */
export function checkDate(input: DateInput, student: Zones): { ok: true; value: CheckedDate } | { ok: false; message: string } {
  const kind = DATE_KINDS.find((k) => k.id === input.kind)?.id;
  if (!kind) return { ok: false, message: 'Choose what the date is for.' };
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(input.date ?? '').trim());
  if (!m) return { ok: false, message: 'Pick the date.' };
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const real = new Date(Date.UTC(year, month - 1, day));
  if (real.getUTCFullYear() !== year || real.getUTCMonth() !== month - 1 || real.getUTCDate() !== day || year < 2000 || year > 2100) return { ok: false, message: 'That is not a real date.' };
  const tz = input.zone === 'their' ? student.their_tz : input.zone === 'home' ? student.home_tz : null;
  if (!tz) return { ok: false, message: 'Say whose time the date is in.' };
  const city = input.zone === 'their' ? student.their_city : student.home_city;
  const note = String(input.note ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  if (note.length > 80) return { ok: false, message: 'Keep the note under 80 characters.' };
  if (findLockedData(note).length > 0) return { ok: false, message: "Don't put passport, visa or other document numbers in the note. Nothing was saved." };

  const timeText = String(input.time ?? '').trim();
  if (!timeText) return { ok: true, value: { kind, onDate: m[0], atTime: null, tz, at: null, note, warning: null } };
  const t = /^(\d{1,2}):(\d{2})$/.exec(timeText);
  if (!t || Number(t[1]) > 23 || Number(t[2]) > 59) return { ok: false, message: 'Give the time as hours and minutes, like 10:30, or leave it empty.' };
  const hour = Number(t[1]);
  const minute = Number(t[2]);
  const instant = zonedToUtc({ year, month, day, hour, minute }, tz);
  if (instant.kind === 'gap') return { ok: false, message: `${formatClock(hour, minute)} does not exist in ${city} on that day, because the clocks go forward. Check the time and try again.` };
  const warning = instant.kind === 'ambiguous' ? `${formatClock(hour, minute)} happens twice in ${city} that night, because the clocks go back. I used the first one.` : null;
  return { ok: true, value: { kind, onDate: m[0], atTime: `${String(hour).padStart(2, '0')}:${t[2]}`, tz, at: instant.date, note, warning } };
}

export async function addDate(db: Db, studentId: string, d: CheckedDate, now: Date): Promise<string> {
  const id = newId('vd');
  await db.query('INSERT INTO visa_dates (id, student_id, kind, on_date, at_time, tz, at, note, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)', [id, studentId, d.kind, d.onDate, d.atTime, d.tz, d.at ? ts(d.at) : null, d.note, ts(now)]);
  return id;
}

export async function removeDate(db: Db, studentId: string, id: string): Promise<boolean> {
  const rows = await db.query('DELETE FROM visa_dates WHERE student_id = $1 AND id = $2 RETURNING id', [studentId, id]);
  return rows.length > 0;
}

type DateRow = { id: string; kind: DateKind; on_date: string; at_time: string | null; tz: string; at: Date | null; note: string };

export type DateView = {
  id: string;
  label: string;
  note: string;
  /** In the student's own time. */
  mine: string;
  /** Where it happens, when that is a different time zone. Empty otherwise. */
  there: string;
  /** "in 18 days" */
  when: string;
};

function longDay(year: number, month: number, day: number): string {
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return `${WEEKDAY_NAMES[weekday]}, ${MONTH_NAMES[month - 1]} ${day}, ${year}`;
}

function longDayOf(at: Date, tz: string): string {
  const p = zonedParts(at, tz);
  return longDay(p.year, p.month, p.day);
}

/** Shows one saved date in the student's own time, and where it happens when that differs. */
export function describeDate(row: DateRow, student: Zones, now: Date): DateView {
  const label = DATE_KINDS.find((k) => k.id === row.kind)?.label ?? row.kind;
  const [y, m, d] = row.on_date.split('-').map(Number);
  if (!row.at) {
    // A day with no time: the calendar day is the same wherever you are, so count whole calendar days.
    const today = zonedParts(now, student.home_tz);
    const days = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(today.year, today.month - 1, today.day)) / 86_400_000);
    const when = days === 0 ? 'today' : days === 1 ? 'tomorrow' : days === -1 ? 'yesterday' : days > 0 ? `in ${days} days` : `${-days} days ago`;
    return { id: row.id, label, note: row.note, mine: longDay(y, m, d), there: '', when };
  }
  const at = new Date(row.at);
  const mine = `${longDayOf(at, student.home_tz)}, ${formatTime(at, student.home_tz)} ${student.home_city} time`;
  const otherCity = row.tz === student.their_tz ? student.their_city : row.tz === student.home_tz ? student.home_city : row.tz;
  const there = row.tz === student.home_tz ? '' : `${longDayOf(at, row.tz)}, ${formatTime(at, row.tz)} in ${otherCity}`;
  return { id: row.id, label, note: row.note, mine, there, when: countdown(now, at) };
}

export async function listDates(db: Db, student: Zones & { id: string }, now: Date): Promise<DateView[]> {
  const rows = await db.query<DateRow>('SELECT id, kind, on_date, at_time, tz, at, note FROM visa_dates WHERE student_id = $1 ORDER BY on_date, at_time NULLS FIRST, created_at, id', [student.id]);
  return rows.map((r) => describeDate(r, student, now));
}
