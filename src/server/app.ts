// The running app: one database, one clock, one agent context for this process.
//
// Tonight the whole app runs as a simulation. The clock is a test clock that is
// saved in the database, so "skip to morning" plays the night through the real
// agent loop and the screens show what actually happened.
import { TestClock, type Clock } from '@/core/clock';
import { zonedParts, zonedToUtc } from '@/core/time';
import { LocalNotifier, LocalOutbox, SampleLookup } from '@/adapters/outside';
import { pickModel } from '@/adapters/model';
import { appDb, ts, type Db } from './db/client';
import { runUntil } from './engine/queue';
import { getStudent, type Ctx, type StudentRow } from './engine/store';
import { ASHA_ID } from './sim/asha';
import { EXAMPLE_START, seedExample } from './sim/seed';

class AppClock implements Clock {
  private inner: TestClock;
  constructor(start: Date) {
    this.inner = new TestClock(start);
  }
  now(): Date {
    return this.inner.now();
  }
  set(to: Date): void {
    this.inner.set(to);
  }
  /** Only "start over" may move time back. */
  restart(to: Date): void {
    this.inner = new TestClock(to);
  }
}

type State = { db: Db; clock: AppClock; ctx: Ctx & { clock: AppClock } };

const holder = globalThis as unknown as { __nightShift?: { state?: Promise<State>; chain: Promise<unknown> } };

function box() {
  if (!holder.__nightShift) holder.__nightShift = { chain: Promise.resolve() };
  return holder.__nightShift;
}

async function saveClock(s: State): Promise<void> {
  await s.db.query('INSERT INTO sim_clock (id, now) VALUES (1, $1) ON CONFLICT (id) DO UPDATE SET now = EXCLUDED.now', [ts(s.clock.now())]);
}

async function rebuild(s: State): Promise<void> {
  // The record of money spent on the model survives "Start over", so the spending cap can't be reset by it.
  const tables = await s.db.query<{ tablename: string }>("SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('meta', 'model_usage')");
  await s.db.exec(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  await s.db.exec('INSERT INTO control (id, stop_all) VALUES (1, FALSE)');
  s.clock.restart(new Date(EXAMPLE_START));
  await seedExample(s.ctx);
  await saveClock(s);
}

async function boot(): Promise<State> {
  const db = await appDb();
  const saved = await db.one<{ now: Date }>('SELECT now FROM sim_clock WHERE id = 1');
  const clock = new AppClock(saved ? new Date(saved.now) : new Date(EXAMPLE_START));
  const spent = await db.one<{ total: number }>('SELECT COALESCE(SUM(cost_usd), 0)::float8 AS total FROM model_usage');
  const ctx: State['ctx'] = { db, clock, model: pickModel(spent?.total ?? 0), email: new LocalOutbox(), lookup: new SampleLookup(), notifier: new LocalNotifier(), pace: { replyMinutes: 2, holdMinutes: 1 } };
  const state: State = { db, clock, ctx };
  // Browser tests always start from a fresh example night.
  if (!saved || process.env.NIGHT_SHIFT_TEST_CONTROLS === '1') await rebuild(state);
  return state;
}

function state(): Promise<State> {
  const b = box();
  if (!b.state) b.state = boot();
  return b.state;
}

export type App = { ctx: Ctx; db: Db; student: StudentRow; now: Date; standIn: boolean; modelName: string };

/** A snapshot for reading. */
export async function app(): Promise<App> {
  const s = await state();
  return { ctx: s.ctx, db: s.db, student: await getStudent(s.db, ASHA_ID), now: s.clock.now(), standIn: s.ctx.model.isStandIn, modelName: s.ctx.model.name };
}

/** Everything that changes data runs one at a time, so two taps can never run the same queue job twice. */
export async function mutate<T>(fn: (a: App) => Promise<T>): Promise<T> {
  const b = box();
  const run = async () => {
    const s = await state();
    const result = await fn(await app());
    // Time stands still between skips, so anything that became due right now (a first email that
    // "sends now") is done before the screen comes back.
    await runUntil(s.ctx, s.clock.now());
    for (const u of s.ctx.model.takeUsage()) {
      await s.db.query('INSERT INTO model_usage (at, model, purpose, input_tokens, output_tokens, cost_usd) VALUES ($1, $2, $3, $4, $5, $6)', [ts(s.clock.now()), u.model, u.purpose, u.inputTokens, u.outputTokens, u.costUsd]);
    }
    await saveClock(s);
    return result;
  };
  const next = b.chain.then(run, run);
  b.chain = next.catch(() => undefined);
  return next;
}

/** Moves simulated time forward, running every queued job that falls due on the way. */
export async function advanceTo(target: Date): Promise<void> {
  await mutate(async (a) => {
    if (target > a.ctx.clock.now()) await runUntil(a.ctx, target);
  });
}

/** Wipes everything and rebuilds the example evening. */
export async function startOver(): Promise<void> {
  const b = box();
  const run = async () => rebuild(await state());
  const next = b.chain.then(run, run);
  b.chain = next.catch(() => undefined);
  await next;
}

/** The next time the clock in a zone reads "HH:MM", strictly after now. */
export function nextTimeOfDay(now: Date, tz: string, hhmm: string): Date {
  const [h, m] = hhmm.split(':').map(Number);
  const p = zonedParts(now, tz);
  for (let i = 0; i < 3; i++) {
    const d = new Date(Date.UTC(p.year, p.month - 1, p.day + i));
    const at = zonedToUtc({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: h, minute: m }, tz).date;
    if (at > now) return at;
  }
  return new Date(now.getTime() + 86_400_000);
}

export function testControlsOn(): boolean {
  return process.env.NIGHT_SHIFT_TEST_CONTROLS === '1';
}
