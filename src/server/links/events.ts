// Link events that wait in the queue: the morning summary, the 30-day deletion,
// and the simulated visitors of the example night. Simulated visitors use exactly
// the same functions as a real person on the link page.
import { askOnLink, hashKey, LinkError, linkByToken, purgeDue, saveAnswer, startVisit, summarizeLink, type VisitorRow } from './engine';
import type { Ctx } from '../engine/store';

export type LinkEvent =
  | { type: 'visit'; token: string; sim: string; firstName: string; room: string; tz?: string }
  | { type: 'answer'; token: string; sim: string; questionId: string; optionId: string }
  | { type: 'ask'; token: string; sim: string; text: string }
  | { type: 'summary'; jobId: string }
  | { type: 'purge'; visitorId: string };

function simKey(token: string, sim: string): string {
  return `sim:${token}:${sim}`;
}

async function simVisitor(ctx: Ctx, token: string, sim: string): Promise<VisitorRow | null> {
  const link = await linkByToken(ctx.db, token);
  if (!link) return null;
  return ctx.db.one<VisitorRow>('SELECT * FROM link_visitors WHERE link_id = $1 AND key_hash = $2', [link.id, hashKey(simKey(token, sim))]);
}

export async function handleLinkEvent(ctx: Ctx, e: LinkEvent): Promise<void> {
  try {
    if (e.type === 'summary') {
      await summarizeLink(ctx, e.jobId);
    } else if (e.type === 'purge') {
      await purgeDue(ctx);
    } else if (e.type === 'visit') {
      await startVisit(ctx, e.token, { firstName: e.firstName, room: e.room, tz: e.tz, key: simKey(e.token, e.sim) });
    } else if (e.type === 'answer') {
      const v = await simVisitor(ctx, e.token, e.sim);
      if (v) await saveAnswer(ctx, v.id, e.questionId, e.optionId);
    } else if (e.type === 'ask') {
      const v = await simVisitor(ctx, e.token, e.sim);
      if (v) await askOnLink(ctx, v.id, e.text);
    }
  } catch (err) {
    // A visitor who meets a closed, expired or full link simply gets nowhere. That is not a failed job.
    if (err instanceof LinkError) return;
    throw err;
  }
}
