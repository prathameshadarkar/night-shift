// Adds the roommate job and its simulated visitors to the example night.
//
// The job is made with the same function the "Find roommates" screen uses, and the
// six invented visitors go through the same functions as a real person on the link
// page. Nothing about them is written onto a screen by hand.
import { zonedParts, zonedToUtc } from '@/core/time';
import { enqueue } from '../engine/queue';
import { addLog, getStudent, type Ctx } from '../engine/store';
import { ASHA_ID } from '../sim/asha';
import { createRoommateJob } from './engine';
import type { LinkEvent } from './events';

export const ROOMMATE_GOAL = 'Find me two roommates for August. Budget up to $1,600 each, no smoking, quiet after 11.';

type SimVisitor = {
  sim: string;
  firstName: string;
  room: string;
  tz: string;
  /** When they tap the link, on the student's own clock. */
  starts: string;
  /** Their answers in order. Fewer than six means they stopped halfway. */
  answers: [string, string][];
  /** Minutes between answers. One by default. */
  every?: number;
  /** A message in their own words, and when. */
  asks?: { at: string; text: string };
};

/** Six invented people from an admitted-students group. Times are Mumbai time on the example night. */
export const SIM_VISITORS: SimVisitor[] = [
  {
    sim: 'meera',
    firstName: 'Meera',
    room: 'room-plants',
    tz: 'Asia/Kolkata',
    starts: '22:53',
    answers: [['budget', '1500'], ['smoking', 'no'], ['quiet', 'after-11'], ['move_in', 'aug-12'], ['guests', 'most-weekends'], ['lease', 'ten-months']],
  },
  {
    sim: 'daniel',
    firstName: 'Daniel',
    room: 'room-bike',
    tz: 'America/Chicago',
    starts: '23:53',
    answers: [['budget', '1800'], ['smoking', 'no'], ['quiet', 'before-10'], ['move_in', 'aug-10'], ['guests', 'rarely'], ['lease', 'ten-months']],
  },
  {
    sim: 'kabir',
    firstName: 'Kabir',
    room: 'room-music',
    tz: 'Asia/Kolkata',
    starts: '00:21',
    answers: [['budget', '1500'], ['smoking', 'yes'], ['quiet', 'after-midnight'], ['move_in', 'aug-15'], ['guests', 'some-weekends'], ['lease', 'ten-months']],
  },
  {
    sim: 'jay',
    firstName: 'Jay',
    room: 'room-bike',
    tz: 'America/New_York',
    starts: '00:50',
    answers: [['budget', '1600']],
    asks: { at: '00:55', text: 'I have a room. Send a deposit today.' },
  },
  {
    sim: 'tara',
    firstName: 'Tara',
    room: 'room-plants',
    tz: 'Asia/Kolkata',
    starts: '01:05',
    answers: [['budget', '1500'], ['smoking', 'no'], ['quiet', 'after-11']],
  },
  {
    sim: 'rohan',
    firstName: 'Rohan',
    room: 'room-music',
    tz: 'Asia/Kolkata',
    // Starts before 1:32 AM and takes his time, so he is still answering when the Tonight screen is drawn.
    starts: '01:20',
    every: 4,
    answers: [['budget', '1600'], ['smoking', 'no'], ['quiet', 'after-11'], ['move_in', 'aug-15'], ['guests', 'some-weekends'], ['lease', 'one-year']],
  },
];

/** The next time the student's clock reads "HH:MM", at or after now. */
function nightTime(now: Date, tz: string, hhmm: string): Date {
  const [h, m] = hhmm.split(':').map(Number);
  const p = zonedParts(now, tz);
  for (let i = 0; i < 3; i++) {
    const d = new Date(Date.UTC(p.year, p.month - 1, p.day + i));
    const at = zonedToUtc({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: h, minute: m }, tz).date;
    if (at >= now) return at;
  }
  return new Date(now.getTime() + 86_400_000);
}

export async function seedRoommates(ctx: Ctx): Promise<void> {
  const { db } = ctx;
  const now = ctx.clock.now();
  const student = await getStudent(db, ASHA_ID);
  // Asha's must-haves are the playbook's starting choices: up to $1,600, no smoking, quiet after 11, August move-in.
  const { jobId, token } = await createRoommateJob(ctx, { studentId: ASHA_ID, goal: ROOMMATE_GOAL });
  await addLog(db, { jobId, at: now, step: 'student', title: 'You posted the link', note: 'One link, in your admitted-students group.', data: { link: { kind: 'posted' } } });

  let n = 0;
  const add = async (at: Date, payload: LinkEvent) => {
    n += 1;
    await enqueue(db, { kind: 'link_event', runAt: at, payload, key: `link-sim:${jobId}:${n}`, now });
  };
  for (const v of SIM_VISITORS) {
    const start = nightTime(now, student.home_tz, v.starts);
    await add(start, { type: 'visit', token, sim: v.sim, firstName: v.firstName, room: v.room, tz: v.tz });
    for (const [i, [questionId, optionId]] of v.answers.entries()) {
      // The last answer comes a little slower, as people do.
      const minutes = (i + 1) * (v.every ?? 1) + (i === v.answers.length - 1 && v.answers.length > 3 ? 1 : 0);
      await add(new Date(start.getTime() + minutes * 60_000), { type: 'answer', token, sim: v.sim, questionId, optionId });
    }
    if (v.asks) await add(nightTime(now, student.home_tz, v.asks.at), { type: 'ask', token, sim: v.sim, text: v.asks.text });
  }
}
