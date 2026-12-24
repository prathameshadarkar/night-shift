// What the model cost today, per student, so the number is always in front of the owner.
// Every model call the app makes is written to model_usage. Tonight that table is empty,
// because the stand-in is in use and no model is called.
import { zonedParts, zonedToUtc } from '@/core/time';
import type { Db } from '../db/client';
import type { StudentRow } from '../engine/store';

export type DayCost = {
  /** The start of the student's day, in their own time zone. */
  since: Date;
  students: number;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  /** The day's cost divided by the number of students. */
  perStudentUsd: number;
  byPurpose: { purpose: string; calls: number; costUsd: number }[];
};

export async function costToday(db: Db, student: Pick<StudentRow, 'home_tz'>, now: Date): Promise<DayCost> {
  const p = zonedParts(now, student.home_tz);
  const since = zonedToUtc({ year: p.year, month: p.month, day: p.day, hour: 0, minute: 0 }, student.home_tz).date;
  const rows = await db.query<{ purpose: string; calls: number; input_tokens: number; output_tokens: number; cost: number }>(
    `SELECT purpose, COUNT(*)::int AS calls, COALESCE(SUM(input_tokens), 0)::int AS input_tokens, COALESCE(SUM(output_tokens), 0)::int AS output_tokens, COALESCE(SUM(cost_usd), 0)::float8 AS cost
     FROM model_usage WHERE at >= $1 AND at <= $2 GROUP BY purpose ORDER BY purpose`,
    [since.toISOString(), now.toISOString()],
  );
  const n = await db.one<{ n: number }>('SELECT COUNT(*)::int AS n FROM students');
  const students = Math.max(1, n?.n ?? 1);
  const costUsd = rows.reduce((s, r) => s + Number(r.cost), 0);
  return {
    since,
    students,
    calls: rows.reduce((s, r) => s + r.calls, 0),
    inputTokens: rows.reduce((s, r) => s + r.input_tokens, 0),
    outputTokens: rows.reduce((s, r) => s + r.output_tokens, 0),
    costUsd,
    perStudentUsd: costUsd / students,
    byPurpose: rows.map((r) => ({ purpose: r.purpose, calls: r.calls, costUsd: Number(r.cost) })),
  };
}

/** One plain line for the owner. */
export function costLine(c: DayCost, standIn: boolean): string {
  if (c.calls === 0) return standIn ? '$0.00 today: no model was called. The stand-in ranks suggestions.' : '$0.00 today: no model call has been made yet.';
  const per = c.perStudentUsd < 0.01 ? 'under $0.01' : `$${c.perStudentUsd.toFixed(2)}`;
  return `${per} per student today: ${c.calls} model call${c.calls === 1 ? '' : 's'}, ${c.inputTokens.toLocaleString('en-US')} tokens in and ${c.outputTokens.toLocaleString('en-US')} out, $${c.costUsd.toFixed(2)} in all.`;
}
