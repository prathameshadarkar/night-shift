// The durable job queue: a table. Scheduled sends, incoming replies, follow-ups
// and reports all wait here with a time and a unique key, so a crash or a retry
// can never run the same job twice.
import { json, ts, type Db } from '../db/client';
import { handleFollowUp, handleInbound, handleMorning, handleSend, handleSendFirst } from './handlers';
import { handleLinkEvent, type LinkEvent } from '../links/events';
import { handleCheckIn, scheduleCheckIns } from '../proactive/checkin';
import { isStopAll, type Ctx } from './store';

export type QueueKind = 'send_first' | 'inbound' | 'send' | 'follow_up' | 'morning' | 'link_event' | 'checkin';

export type QueueItem = { id: number; kind: QueueKind; run_at: Date; payload: Record<string, unknown>; status: string; dedupe_key: string; attempts: number };

/** Adds a job. A job with the same key is added only once, ever. */
export async function enqueue(db: Db, job: { kind: QueueKind; runAt: Date; payload: Record<string, unknown>; key: string; now: Date }): Promise<boolean> {
  const rows = await db.query<{ id: number }>(
    `INSERT INTO queue (kind, run_at, payload, dedupe_key, created_at) VALUES ($1, $2, $3::jsonb, $4, $5)
     ON CONFLICT (dedupe_key) DO NOTHING RETURNING id`,
    [job.kind, ts(job.runAt), json(job.payload), job.key, ts(job.now)],
  );
  return rows.length > 0;
}

export async function nextDue(db: Db, until: Date): Promise<QueueItem | null> {
  return db.one<QueueItem>("SELECT * FROM queue WHERE status = 'pending' AND run_at <= $1 ORDER BY run_at, id LIMIT 1", [ts(until)]);
}

const MAX_ATTEMPTS = 3;

/** Runs one job inside a transaction. If it fails, nothing it did is kept and it is tried again later. */
export async function runItem(ctx: Ctx, item: QueueItem): Promise<void> {
  const now = ctx.clock.now();
  // Stop everything: nothing is sent. Incoming messages are still recorded, and nothing is done about them.
  if (item.kind !== 'inbound' && (await isStopAll(ctx.db))) {
    await ctx.db.query("UPDATE queue SET status = 'cancelled', finished_at = $2, last_error = 'Stop everything was on.' WHERE id = $1", [item.id, ts(now)]);
    return;
  }
  try {
    await ctx.db.tx(async (tx) => {
      const inner: Ctx = { ...ctx, db: tx };
      const p = item.payload;
      if (item.kind === 'send_first') await handleSendFirst(inner, p as { jobId: string });
      else if (item.kind === 'inbound') await handleInbound(inner, p as Parameters<typeof handleInbound>[1]);
      else if (item.kind === 'send') await handleSend(inner, p as Parameters<typeof handleSend>[1]);
      else if (item.kind === 'follow_up') await handleFollowUp(inner, p as { jobId: string });
      else if (item.kind === 'morning') await handleMorning(inner, p as { studentId: string });
      else if (item.kind === 'link_event') await handleLinkEvent(inner, p as LinkEvent);
      else if (item.kind === 'checkin') await handleCheckIn(inner, p as Parameters<typeof handleCheckIn>[1]);
      else throw new Error(`Unknown queue job: ${String(item.kind)}`);
    });
    await ctx.db.query("UPDATE queue SET status = 'done', attempts = attempts + 1, finished_at = $2 WHERE id = $1", [item.id, ts(ctx.clock.now())]);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const attempts = item.attempts + 1;
    if (attempts >= MAX_ATTEMPTS) {
      await ctx.db.query("UPDATE queue SET status = 'failed', attempts = $2, last_error = $3, finished_at = $4 WHERE id = $1", [item.id, attempts, message, ts(ctx.clock.now())]);
    } else {
      const retryAt = new Date(ctx.clock.now().getTime() + 60_000);
      await ctx.db.query('UPDATE queue SET attempts = $2, last_error = $3, run_at = $4 WHERE id = $1', [item.id, attempts, message, ts(retryAt)]);
    }
  }
}

/**
 * Runs every job that is due up to a moment, in time order, moving the clock to each job's time.
 * With the test clock this plays a whole night in seconds.
 */
export async function runUntil(ctx: Ctx, until: Date): Promise<number> {
  // The two daily check-ins of each student that fall in this stretch of time go on the queue first.
  await scheduleCheckIns(ctx.db, ctx.clock.now(), until);
  let ran = 0;
  for (;;) {
    const item = await nextDue(ctx.db, until);
    if (!item) break;
    const due = new Date(item.run_at);
    if (ctx.clock.set && due > ctx.clock.now()) ctx.clock.set(due);
    await runItem(ctx, item);
    ran += 1;
    if (ran > 10_000) throw new Error('The queue did not settle. Stopping to avoid running for ever.');
  }
  if (ctx.clock.set && until > ctx.clock.now()) ctx.clock.set(until);
  return ran;
}

export async function failedJobs(db: Db): Promise<{ kind: string; last_error: string | null }[]> {
  return db.query("SELECT kind, last_error FROM queue WHERE status = 'failed' ORDER BY id");
}
