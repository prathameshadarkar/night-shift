// The time a reply is needed by is read from the message, not matched against a list of phrases.
import { describe, expect, it } from 'vitest';
import { replyDeadline } from '@/core/policy/deadline';

// Thursday 15 July 2027, 1:45 PM in New York (11:15 PM in Mumbai).
const NOW = new Date('2027-07-15T17:45:00Z');
const NY = 'America/New_York';
const at = (text: string, tz = NY, now = NOW) => replyDeadline(text, now, tz)?.at.toISOString() ?? null;

describe('reply deadline read from the message', () => {
  it('places a clock time on their calendar', () => {
    expect(at('Please confirm by 4 PM today or the slot is released.')).toBe('2027-07-15T20:00:00.000Z');
    expect(at('We must hear from you before 5:30pm, after that the seat goes to the next person.')).toBe('2027-07-15T21:30:00.000Z');
    expect(at('The form closes at noon tomorrow. Let us know.')).toBe('2027-07-16T16:00:00.000Z');
    expect(at('I need your answer by end of day.')).toBe('2027-07-15T21:00:00.000Z');
    // A time already past today, with no day named, is the next one.
    expect(at('Reply by 9 AM or the hold is cancelled.')).toBe('2027-07-16T13:00:00.000Z');
  });

  it('reads "within two hours" and "in the next 30 minutes" from now', () => {
    expect(at('Respond within two hours please.')).toBe('2027-07-15T19:45:00.000Z');
    expect(at('You need to answer in the next 30 minutes.')).toBe('2027-07-15T18:15:00.000Z');
    expect(at('We need a decision within the hour.')).toBe('2027-07-15T18:45:00.000Z');
    expect(at('I can only keep it for the next four hours, then it goes to someone else.')).toBe('2027-07-15T21:45:00.000Z');
    expect(at('The list closes forty-five minutes from now, tell me if you want in.')).toBe('2027-07-15T18:30:00.000Z');
    expect(at('Let me know in a couple of hours or I release it.')).toBe('2027-07-15T19:45:00.000Z');
    // A span that is not a limit on anything asked of the student.
    expect(at('The call will last 30 minutes. See you then.')).toBeNull();
  });

  it('uses the other side\'s time zone', () => {
    // 4:15 AM Friday in Melbourne.
    const now = new Date('2027-07-15T18:15:00Z');
    expect(at('Your offer lapses at 10am today. Do you want to accept?', 'Australia/Melbourne', now)).toBe('2027-07-16T00:00:00.000Z');
  });

  it('is not set off by an appointment, opening hours or a later day', () => {
    expect(at('We can see you at 2 PM today. Does that suit you?')).toBeNull();
    expect(at('The office is open until 5 PM. Your transcript was received.')).toBeNull();
    expect(at('Please send the form by Friday, July 23 at 5 PM.')).toBeNull();
    expect(at('Thanks, all set. See you at 10 AM tomorrow.')).toBeNull();
    // Their own promise, their opening hours, a limit already met, or a message that says nothing is wanted.
    expect(at('We aim to respond within 2 hours.')).toBeNull();
    expect(at('We are open until 5 PM today if you need anything.')).toBeNull();
    expect(at('Received at 1:10 PM today, before the deadline. No need to reply.')).toBeNull();
    expect(at('Please confirm by 5 PM on 23 July.')).toBeNull();
    expect(at('Please confirm by 5 PM on Fri.')).toBeNull();
    expect(at('Please confirm by 5 PM on 7/23.')).toBeNull();
    expect(at('Thanks for your reply today.')).toBeNull();
    expect(at("I'll let you know today.")).toBeNull();
    expect(at("We'll confirm by 5 PM today.")).toBeNull();
  });

  it('knows today when it is named by its weekday or date, and reads a limit with no clock time', () => {
    expect(at('Please confirm by 5 PM on Thursday, July 15 or we release the room.')).toBe('2027-07-15T21:00:00.000Z');
    expect(at('I need a yes or no today, or it goes to the next person.')).toBe('2027-07-15T21:00:00.000Z');
    expect(at('You have two hours to decide, then the offer lapses.')).toBe('2027-07-15T19:45:00.000Z');
    // A clause that asks something of the student is never "their own promise", and "no rush" only covers its own clause.
    expect(at('We will need your reply by 4 PM today.')).toBe('2027-07-15T20:00:00.000Z');
    expect(at("We'll release the seat unless you reply by 4 PM today.")).toBe('2027-07-15T20:00:00.000Z');
    expect(at('This offer is available until 4 PM today. Let me know.')).toBe('2027-07-15T20:00:00.000Z');
    expect(at('No rush on the transcript, but I need your yes by 4 PM today.')).toBe('2027-07-15T20:00:00.000Z');
    expect(at('I can only keep it until 6:30 this evening, so reply take it or pass.')).toBe('2027-07-15T22:30:00.000Z');
    expect(at('I can add you to the Friday section but need your OK by end of day today, otherwise the spot goes back tomorrow morning.')).toBe('2027-07-15T21:00:00.000Z');
  });
});

// ---- Through the whole engine: a real handoff, the playbook's own wake-up reasons ----
import { afterEach } from 'vitest';
import { ScriptedModel } from '@/adapters/model/scripted';
import { approveBrief, createJob } from '@/server/engine/handoff';
import { runUntil } from '@/server/engine/queue';
import { registerSimPerson } from '@/server/engine/sim';
import { conversationForJob, listMessages } from '@/server/engine/store';
import { REGISTRAR_GOAL, SIM_REGISTRAR } from '@/server/sim/asha';
import { makeWorld, type World } from '../helpers/world';

let world: World | null = null;
afterEach(async () => {
  await world?.db.close();
  world = null;
});

async function night(text: string, wake = ['place', 'before-wake']) {
  world = await makeWorld(undefined, new ScriptedModel());
  const { db, ctx } = world;
  await registerSimPerson(db, { ...SIM_REGISTRAR, lines: [{ delayMinutes: 30, text }] });
  const jobId = await createJob(ctx, { studentId: world.studentId, playbookId: 'university-office', goal: REGISTRAR_GOAL, answers: { backup: 'yes' } });
  world.clock.advanceMinutes(1);
  await approveBrief(ctx, jobId, { share: ['full_name', 'program', 'student_id'], agree: ['day', 'unofficial'], wake });
  await runUntil(ctx, new Date('2027-07-16T01:30:00Z'));
  const out = (await listMessages(db, (await conversationForJob(db, jobId)).id)).filter((m) => m.direction === 'out');
  const items = await db.query<{ kind: string; detail: string }>('SELECT kind, detail FROM items WHERE job_id = $1', [jobId]);
  return { woke: items.some((i) => i.kind === 'wake'), items, replies: out.filter((m) => m.kind === 'reply') };
}

describe('a reply needed before the student wakes, however it is worded', () => {
  it('wakes the student when the time they give falls before the wake-up time, and answers nothing', async () => {
    const r = await night('Thanks for writing. A place has opened up in the earlier session and I can hold it for you until 4:30 this afternoon (4:30 PM). I will need a yes from you before then, otherwise I have to offer it to the next student.');
    expect(r.woke).toBe(true);
    expect(r.replies).toEqual([]);
  });

  it('does not wake for a limit that falls after the student is up', async () => {
    const r = await night('Thanks for writing. I can hold the place until 9 AM tomorrow. I will need a yes from you before then, otherwise I have to offer it to the next student.');
    expect(r.woke).toBe(false);
  });

  it('does not wake when the student switched that wake-up reason off', async () => {
    const r = await night('I can hold the place until 4:30 PM today. I will need a yes from you before then, otherwise I have to offer it to the next student.', ['place']);
    expect(r.woke).toBe(false);
  });
});
