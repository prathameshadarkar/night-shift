// Student reports: six quick questions about opening an account. The list starts
// empty and the screen says so. Nobody can pay to add, remove or reorder reports.
import { randomUUID } from 'node:crypto';
import { findLockedData } from '@/core/policy/patterns';
import { formatMonthDay } from '@/core/time';
import { ts, type Db } from '../db/client';
import type { ReportView } from './rules';

export type ReportInput = { school: string; branch: string; documents: string; accepted: string; howLong: string; surprise: string };

export type CleanReport = { school: string; branch: string; documents: string; accepted: 'yes' | 'no' | 'partly'; howLong: string; surprise: string };

export const NO_NUMBERS = 'Leave out account, card and ID numbers. A report only says what happened.';

const clean = (text: string) => (text ?? '').replace(/\s+/g, ' ').trim();

/** Checks a report before it is saved. Anything that looks like an account, card or ID number is refused. */
export function validateReport(input: ReportInput): { ok: true; report: CleanReport } | { ok: false; message: string } {
  const r = { school: clean(input.school), branch: clean(input.branch), documents: clean(input.documents), accepted: clean(input.accepted).toLowerCase(), howLong: clean(input.howLong), surprise: clean(input.surprise) };
  if (!r.school) return { ok: false, message: 'Say which school you are at.' };
  if (!r.branch) return { ok: false, message: 'Say which branch you went to.' };
  if (!r.documents) return { ok: false, message: 'Say which documents you used.' };
  if (r.accepted !== 'yes' && r.accepted !== 'no' && r.accepted !== 'partly') return { ok: false, message: 'Say whether your documents were accepted.' };
  if (!r.howLong) return { ok: false, message: 'Say roughly how long it took.' };
  if ([r.school, r.branch, r.documents, r.howLong].some((t) => t.length > 120) || r.surprise.length > 400) return { ok: false, message: 'Keep each answer short.' };
  for (const text of [r.school, r.branch, r.documents, r.howLong, r.surprise]) {
    // A run of seven or more digits (spaces and dashes ignored) is an account, card or ID number, not a date or a price.
    if (findLockedData(text).length > 0 || /\d{7,}/.test(text.replace(/[\s-]/g, ''))) return { ok: false, message: NO_NUMBERS };
  }
  return { ok: true, report: { ...r, accepted: r.accepted } };
}

type ReportRow = { id: string; school: string; branch: string; documents: string; accepted: 'yes' | 'no' | 'partly'; how_long: string; surprise: string; created_at: Date };

export async function addReport(db: Db, input: { studentId: string; country: string; bankId: string; report: CleanReport; now: Date }): Promise<string> {
  const id = `rep_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
  await db.query('INSERT INTO bank_reports (id, student_id, country, bank_id, school, branch, documents, accepted, how_long, surprise, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)', [
    id,
    input.studentId,
    input.country,
    input.bankId,
    input.report.school,
    input.report.branch,
    input.report.documents,
    input.report.accepted,
    input.report.howLong,
    input.report.surprise,
    ts(input.now),
  ]);
  return id;
}

/** Every report for one bank, oldest first, with the day shown in the reader's own time zone. */
export async function listReports(db: Db, country: string, bankId: string, tz: string): Promise<ReportView[]> {
  const rows = await db.query<ReportRow>('SELECT id, school, branch, documents, accepted, how_long, surprise, created_at FROM bank_reports WHERE country = $1 AND bank_id = $2 ORDER BY created_at, id', [country, bankId]);
  return rows.map((r) => ({ id: r.id, day: formatMonthDay(new Date(r.created_at), tz), school: r.school, branch: r.branch, documents: r.documents, accepted: r.accepted, howLong: r.how_long, surprise: r.surprise }));
}
