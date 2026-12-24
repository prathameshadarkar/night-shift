// A small world for tests: an in-memory database, a test clock, the scripted
// stand-in, the local outbox and the invented student. Nothing leaves the process.
import { TestClock } from '@/core/clock';
import { LocalNotifier, LocalOutbox, SampleLookup } from '@/adapters/outside';
import { ScriptedModel } from '@/adapters/model/scripted';
import type { Model } from '@/adapters/model/types';
import { openDb, type Db } from '@/server/db/client';
import type { Ctx } from '@/server/engine/store';
import { ASHA_ID, seedStudent } from '@/server/sim/asha';

export type World = { db: Db; clock: TestClock; ctx: Ctx; studentId: string };

/** 9:30 PM on Thursday 15 July 2027 in Mumbai, noon in New York. */
export const HANDOFF_TIME = '2027-07-15T16:00:00Z';

export async function makeWorld(start: string = HANDOFF_TIME, model: Model = new ScriptedModel()): Promise<World> {
  const db = await openDb();
  const clock = new TestClock(start);
  const ctx: Ctx = { db, clock, model, email: new LocalOutbox(), lookup: new SampleLookup(), notifier: new LocalNotifier(), pace: { replyMinutes: 2, holdMinutes: 1 } };
  await seedStudent(db, clock.now());
  return { db, clock, ctx, studentId: ASHA_ID };
}

export function mumbai(date: Date): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date);
}
