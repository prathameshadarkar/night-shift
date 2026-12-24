// Builds the example night. Nothing here is typed onto a screen by hand: the jobs
// are created by running the same handoff, plan and approval steps the screens
// use, and everything after that comes from the agent loop on the test clock.
import { zonedToUtc } from '@/core/time';
import { addConfirmedDeadline } from '../deadlines';
import { approveBrief, createJob } from '../engine/handoff';
import { runUntil } from '../engine/queue';
import { registerSimPerson } from '../engine/sim';
import { getJob, type Ctx } from '../engine/store';
import { seedRoommates } from '../links/seed';
import { ASHA, ASHA_ID, BANK_GOAL, EXAMPLE_EVENING, seedStudent, SIM_BANK, SIM_REGISTRAR } from './asha';

/** Thursday 15 July 2027, 8:40 PM in Mumbai. The example evening opens twenty minutes later, at the 9 PM check-in. */
export const EXAMPLE_START = '2027-07-15T15:10:00Z';

type SeedCtx = Ctx & { clock: Ctx['clock'] & { set: (to: Date) => void } };

export async function seedExample(ctx: SeedCtx): Promise<void> {
  const { db } = ctx;
  const start = ctx.clock.now();
  await seedStudent(db, start);
  await registerSimPerson(db, SIM_REGISTRAR);
  await registerSimPerson(db, SIM_BANK);

  // Two deadlines Asha confirmed earlier, each against the sentence it came from.
  await addConfirmedDeadline(db, {
    studentId: ASHA_ID,
    title: 'Transcript',
    dueAt: zonedToUtc({ year: 2027, month: 7, day: 16, hour: 17, minute: 0 }, ASHA.their_tz).date,
    sourceTz: ASHA.their_tz,
    sourceSentence: 'Please submit your final transcript by Friday, July 16 at 5 PM.',
    needsAnswerFrom: 'registrar',
    playbookId: 'university-office',
    now: start,
  });
  await addConfirmedDeadline(db, {
    studentId: ASHA_ID,
    title: 'Insurance waiver',
    dueAt: zonedToUtc({ year: 2027, month: 8, day: 20, hour: 17, minute: 0 }, ASHA.their_tz).date,
    sourceTz: ASHA.their_tz,
    sourceSentence: 'Waiver requests are due by August 20 at 5 PM.',
    needsAnswerFrom: 'student health office',
    playbookId: 'insurance',
    now: start,
  });

  // Earlier this evening she handed off the bank question. Same steps as the screens.
  const bank = await createJob(ctx, { studentId: ASHA_ID, playbookId: 'bank', goal: BANK_GOAL });
  ctx.clock.set(new Date(start.getTime() + 2 * 60_000));
  const proposed = (await getJob(db, bank)).detail.proposed!;
  await approveBrief(ctx, bank, { share: proposed.share.filter((c) => c.on).map((c) => c.id), agree: proposed.agree.map((c) => c.id), wake: proposed.wake.map((c) => c.id) });

  // And posted the roommate link in her admitted-students group.
  await seedRoommates(ctx);

  await runUntil(ctx, new Date(EXAMPLE_EVENING));
}
