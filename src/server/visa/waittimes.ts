// Wait-time alerts. Plain code, no AI.
//
// Once a month the official table of visa wait times changes. This code compares the
// new table with the last one it read correctly and makes exactly one alert for each
// value that changed at the student's consulate or at another one in the same country.
//
// - Nothing changed: no alert.
// - The page failed to load: no alert, and nothing is remembered from that attempt.
// - The table does not look the way it should: alerts stop, and a notice is left for
//   the developer. It never guesses.
// - A real page is read once a day at most.
//
// No real page is read tonight. The only source is SampleWaitTimes: six invented
// monthly updates, marked "example" everywhere they appear. No visa booking site is
// ever touched.
import { z } from 'zod';
import { MONTH_NAMES, zonedParts } from '@/core/time';
import { json, ts, type Db } from '../db/client';
import { newId } from '../engine/store';
import { consulateById, SAMPLE_CONSULATES, type Consulate } from './data';

export type WaitRow = { consulateId: string; visaType: string; months: number | null };

export type WaitTimeUpdate = {
  /** The date printed on the update, "YYYY-MM-DD". */
  publishedOn: string;
  /** Where it came from, in words. */
  source: string;
  /** True for invented numbers. Shown as "(example)" on every alert. */
  example: boolean;
  rows: WaitRow[];
};

export type LoadResult = { ok: true; raw: unknown } | { ok: false; reason: string };

export interface WaitTimeSource {
  readonly name: string;
  /** True when loading goes out to a real website. Such a source is read once a day at most. */
  readonly live: boolean;
  /** Loads the latest monthly update, as it was published. */
  latest(): Promise<LoadResult>;
}

// ---------- The local sample version ----------

const POSTS = ['mumbai', 'new-delhi', 'chennai', 'hyderabad', 'kolkata', 'lagos', 'abuja'];

// Invented numbers: months of wait for a student visa interview, one line per monthly update.
const EXAMPLE_F1: [string, number[]][] = [
  ['2027-02-01', [4, 5, 3, 4, 2, 6, 5]],
  ['2027-03-01', [4, 5, 3, 4, 2, 6, 5]],
  ['2027-04-01', [2, 5, 3, 4, 2, 5, 5]],
  ['2027-05-01', [2, 3, 4, 4, 2, 5, 5]],
  ['2027-06-01', [2, 3, 4, 4, 2, 5, 5]],
  ['2027-07-01', [3, 3, 4, 3, 2, 5, 4]],
];
const EXAMPLE_J1: number[][] = [
  [3, 4, 3, 3, 2, 5, 4],
  [3, 4, 3, 3, 2, 5, 4],
  [3, 4, 3, 3, 2, 5, 4],
  [2, 4, 3, 3, 2, 5, 4],
  [2, 4, 3, 3, 1, 5, 4],
  [2, 4, 3, 3, 1, 4, 4],
];

export const EXAMPLE_SOURCE_NAME = 'Example wait-time table (invented numbers)';
export const EXAMPLE_UPDATES = EXAMPLE_F1.length;

/** The raw form of one example update, shaped the way the parser expects a published table. */
export function exampleRaw(index: number): unknown {
  const [publishedOn, f1] = EXAMPLE_F1[index];
  return {
    publishedOn,
    source: EXAMPLE_SOURCE_NAME,
    example: true,
    rows: POSTS.flatMap((post, i) => [
      { post, visa: 'F-1', months: f1[i] },
      { post, visa: 'J-1', months: EXAMPLE_J1[index][i] },
    ]),
  };
}

/** Six invented monthly updates. Nothing is fetched from anywhere. */
export class SampleWaitTimes implements WaitTimeSource {
  readonly name = EXAMPLE_SOURCE_NAME;
  readonly live = false;
  constructor(private readonly index: number) {}
  async latest(): Promise<LoadResult> {
    if (this.index < 0 || this.index >= EXAMPLE_F1.length) return { ok: false, reason: 'There is no example update for that month.' };
    return { ok: true, raw: exampleRaw(this.index) };
  }
}

// ---------- Reading an update ----------

const RawSchema = z
  .object({
    publishedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    source: z.string().min(1),
    example: z.boolean().optional(),
    rows: z
      .array(
        z
          .object({
            post: z.string().min(1),
            visa: z.string().min(1),
            months: z.number().int().min(0).max(60).nullable(),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

export type Parsed = { ok: true; update: WaitTimeUpdate } | { ok: false; problem: string };

/**
 * Reads a published table. Anything unexpected (a missing column, a number that is not a
 * number, an empty table, no consulate we know) is reported as a layout change. It never
 * fills a gap with a guess.
 */
export function parseUpdate(raw: unknown, known: Consulate[] = SAMPLE_CONSULATES): Parsed {
  const r = RawSchema.safeParse(raw);
  if (!r.success) {
    const first = r.error.issues[0];
    return { ok: false, problem: `The update did not look as expected at "${first.path.join('.') || 'the top'}": ${first.message}` };
  }
  const [y, m, d] = r.data.publishedOn.split('-').map(Number);
  const real = new Date(Date.UTC(y, m - 1, d));
  if (real.getUTCFullYear() !== y || real.getUTCMonth() !== m - 1 || real.getUTCDate() !== d) return { ok: false, problem: `The update's date, ${r.data.publishedOn}, is not a real date.` };
  const ids = new Set(known.map((c) => c.id));
  const rows = r.data.rows.filter((row) => ids.has(row.post)).map((row) => ({ consulateId: row.post, visaType: row.visa, months: row.months }));
  if (rows.length === 0) return { ok: false, problem: 'The update lists none of the consulates this app knows.' };
  const seen = new Set<string>();
  for (const row of rows) {
    const key = `${row.consulateId}|${row.visaType}`;
    if (seen.has(key)) return { ok: false, problem: `The update lists ${row.consulateId} twice for ${row.visaType}.` };
    seen.add(key);
  }
  return { ok: true, update: { publishedOn: r.data.publishedOn, source: r.data.source, example: !!r.data.example, rows } };
}

// ---------- Comparing two updates ----------

export type Alert = { consulateId: string; visaType: string; from: number | null; to: number | null; publishedOn: string; source: string; message: string };

function months(n: number): string {
  return `${n} month${n === 1 ? '' : 's'}`;
}

export function prettyDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${MONTH_NAMES[m - 1]} ${d}, ${y}`;
}

/** "Mumbai went from 4 months to 2 (example)." */
export function alertMessage(city: string, from: number | null, to: number | null, example: boolean): string {
  const tag = example ? ' (example)' : '';
  if (from === null && to !== null) return `${city} now shows a wait of ${months(to)}${tag}.`;
  if (from !== null && to === null) return `${city} no longer shows a wait time${tag}. It was ${months(from)}.`;
  return `${city} went from ${months(from ?? 0)} to ${to}${tag}.`;
}

/**
 * One alert for each value that changed, for the student's visa type, at the student's
 * consulate or another one in the same country. No earlier update means nothing to compare with.
 */
export function compareUpdates(previous: WaitTimeUpdate | null, next: WaitTimeUpdate, watch: { consulateId: string; visaType: string }, known: Consulate[] = SAMPLE_CONSULATES): Alert[] {
  if (!previous) return [];
  if (next.publishedOn <= previous.publishedOn) return [];
  const mine = known.find((c) => c.id === watch.consulateId);
  if (!mine) return [];
  const alerts: Alert[] = [];
  for (const c of known.filter((k) => k.country === mine.country)) {
    const before = previous.rows.find((r) => r.consulateId === c.id && r.visaType === watch.visaType);
    const after = next.rows.find((r) => r.consulateId === c.id && r.visaType === watch.visaType);
    // A consulate missing from either table is not compared. A missing row is not a change in the wait.
    if (!before || !after) continue;
    if (before.months === after.months) continue;
    alerts.push({ consulateId: c.id, visaType: watch.visaType, from: before.months, to: after.months, publishedOn: next.publishedOn, source: next.source, message: alertMessage(c.city, before.months, after.months, next.example) });
  }
  // The student's own consulate first, then the others by name.
  return alerts.sort((a, b) => Number(b.consulateId === mine.id) - Number(a.consulateId === mine.id) || a.consulateId.localeCompare(b.consulateId));
}

// ---------- Keeping track, per student ----------

export type WatchRow = {
  student_id: string;
  consulate_id: string;
  visa_type: string;
  last_update: WaitTimeUpdate | null;
  last_checked_at: Date | null;
  alerts_stopped: boolean;
  stopped_reason: string | null;
  examples_played: number;
};

export async function getWatch(db: Db, studentId: string): Promise<WatchRow | null> {
  return db.one<WatchRow>('SELECT * FROM visa_watch WHERE student_id = $1', [studentId]);
}

/** Saves which consulate and visa type the student follows. Only choices from the list are accepted. */
export async function chooseConsulate(db: Db, studentId: string, consulateId: string, visaType: string, now: Date, visaTypes: string[]): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!consulateById(consulateId)) return { ok: false, message: 'Pick a consulate from the list.' };
  if (!visaTypes.includes(visaType)) return { ok: false, message: 'Pick a visa type from the list.' };
  await db.query(
    `INSERT INTO visa_watch (student_id, consulate_id, visa_type, updated_at) VALUES ($1, $2, $3, $4)
     ON CONFLICT (student_id) DO UPDATE SET consulate_id = EXCLUDED.consulate_id, visa_type = EXCLUDED.visa_type, updated_at = EXCLUDED.updated_at`,
    [studentId, consulateId, visaType, ts(now)],
  );
  return { ok: true };
}

export type CheckStatus = 'no_watch' | 'stopped' | 'too_soon' | 'load_failed' | 'layout_changed' | 'baseline' | 'already_seen' | 'no_change' | 'alerted';

export type CheckResult = { status: CheckStatus; alerts: Alert[]; detail: string };

function sameDay(a: Date, b: Date, tz: string): boolean {
  const x = zonedParts(a, tz);
  const y = zonedParts(b, tz);
  return x.year === y.year && x.month === y.month && x.day === y.day;
}

/**
 * Loads the latest update from a source and records any alerts. Safe to run again on the
 * same update: nothing is alerted twice.
 */
export async function checkForUpdate(db: Db, studentId: string, source: WaitTimeSource, now: Date): Promise<CheckResult> {
  const watch = await getWatch(db, studentId);
  if (!watch) return { status: 'no_watch', alerts: [], detail: 'No consulate has been picked.' };
  if (watch.alerts_stopped) return { status: 'stopped', alerts: [], detail: watch.stopped_reason ?? 'Alerts are stopped.' };
  // A real page is read once a day at most.
  if (source.live && watch.last_checked_at && sameDay(new Date(watch.last_checked_at), now, 'UTC')) return { status: 'too_soon', alerts: [], detail: 'Already checked today.' };

  const loaded = await source.latest().catch((e: unknown) => ({ ok: false as const, reason: e instanceof Error ? e.message : 'The page could not be loaded.' }));
  await db.query('UPDATE visa_watch SET last_checked_at = $2 WHERE student_id = $1', [studentId, ts(now)]);
  if (!loaded.ok) {
    await db.query("INSERT INTO visa_notices (id, student_id, kind, detail, created_at) VALUES ($1, $2, 'load_failed', $3, $4)", [newId('vn'), studentId, `${source.name}: ${loaded.reason}`, ts(now)]);
    return { status: 'load_failed', alerts: [], detail: loaded.reason };
  }

  const parsed = parseUpdate(loaded.raw);
  if (!parsed.ok) {
    await db.query('UPDATE visa_watch SET alerts_stopped = TRUE, stopped_reason = $2 WHERE student_id = $1', [studentId, parsed.problem]);
    await db.query("INSERT INTO visa_notices (id, student_id, kind, detail, created_at) VALUES ($1, $2, 'layout_changed', $3, $4)", [newId('vn'), studentId, `${source.name}: ${parsed.problem}`, ts(now)]);
    return { status: 'layout_changed', alerts: [], detail: parsed.problem };
  }

  const previous = watch.last_update;
  if (previous && parsed.update.publishedOn <= previous.publishedOn) return { status: 'already_seen', alerts: [], detail: 'This update was already compared.' };
  const alerts = compareUpdates(previous, parsed.update, { consulateId: watch.consulate_id, visaType: watch.visa_type });
  for (const a of alerts) {
    await db.query(
      `INSERT INTO visa_alerts (id, student_id, consulate_id, visa_type, from_months, to_months, published_on, source, message, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (student_id, consulate_id, visa_type, published_on) DO NOTHING`,
      [newId('va'), studentId, a.consulateId, a.visaType, a.from, a.to, a.publishedOn, a.source, a.message, ts(now)],
    );
  }
  await db.query('UPDATE visa_watch SET last_update = $2::jsonb WHERE student_id = $1', [studentId, json(parsed.update)]);
  if (!previous) return { status: 'baseline', alerts: [], detail: 'First update read. There is nothing to compare it with yet.' };
  return alerts.length > 0 ? { status: 'alerted', alerts, detail: `${alerts.length} change${alerts.length === 1 ? '' : 's'}.` } : { status: 'no_change', alerts: [], detail: 'Nothing changed.' };
}

export type AlertRow = { id: string; consulate_id: string; visa_type: string; from_months: number | null; to_months: number | null; published_on: string; source: string; message: string; created_at: Date };

export async function listAlerts(db: Db, studentId: string): Promise<AlertRow[]> {
  return db.query<AlertRow>('SELECT * FROM visa_alerts WHERE student_id = $1 ORDER BY published_on DESC, created_at DESC, id', [studentId]);
}

export type NoticeRow = { id: string; kind: 'load_failed' | 'layout_changed' | 'page_changed'; detail: string; created_at: Date };

export async function listNotices(db: Db, studentId: string): Promise<NoticeRow[]> {
  return db.query<NoticeRow>('SELECT id, kind, detail, created_at FROM visa_notices WHERE student_id = $1 ORDER BY created_at, id', [studentId]);
}
