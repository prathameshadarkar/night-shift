import { afterEach, describe, expect, it } from 'vitest';
import type { OfficeHours } from '@/core/time';
import type { App } from '@/server/app';
import { bestCallTime, callLink, callView, recordCallAnswer } from '@/server/calls';
import { approveBrief, createJob } from '@/server/engine/handoff';
import { runUntil } from '@/server/engine/queue';
import { getJob, getStudent, latestPlan, listLog, planHistory } from '@/server/engine/store';
import { getPlaybook } from '@/server/playbooks';
import { REGISTRAR_GOAL } from '@/server/sim/asha';
import { makeWorld, type World } from '../helpers/world';

const UTILITIES_GOAL = "Find out what's included in our rent and what we have to set up before August 15.";
const MUMBAI = { home_tz: 'Asia/Kolkata', wake_time: '07:00' };
const NY_LINE: OfficeHours = { tz: 'America/New_York', days: [1, 2, 3, 4, 5], open: '08:00', close: '18:00' };

let world: World | null = null;
afterEach(async () => {
  await world?.db.close();
  world = null;
});

async function appFor(w: World): Promise<App> {
  return { ctx: w.ctx, db: w.db, student: await getStudent(w.db, w.studentId), now: w.clock.now(), standIn: true, modelName: 'test' };
}

async function utilitiesJob(w: World): Promise<string> {
  const jobId = await createJob(w.ctx, { studentId: w.studentId, playbookId: 'utilities', goal: UTILITIES_GOAL });
  const proposed = (await getJob(w.db, jobId)).detail.proposed!;
  await approveBrief(w.ctx, jobId, { share: proposed.share.filter((c) => c.on).map((c) => c.id), agree: [], wake: proposed.wake.map((c) => c.id) });
  return jobId;
}

describe('calls: the best time to call, for both time zones', () => {
  it('is right now when their line is open and the student is still up', () => {
    // Thursday 9:00 PM in Mumbai, 11:30 AM in New York.
    const slot = bestCallTime(new Date('2027-07-15T15:30:00Z'), MUMBAI, NY_LINE);
    expect(slot?.start.toISOString()).toBe('2027-07-15T15:45:00.000Z');
    // Until 10:30 PM in Mumbai.
    expect(slot?.end.toISOString()).toBe('2027-07-15T17:00:00.000Z');
  });

  it('waits for their line to open when the student wakes up before them', () => {
    // Friday 7:00 AM in Mumbai is Thursday 9:30 PM in New York: closed.
    const slot = bestCallTime(new Date('2027-07-16T01:30:00Z'), MUMBAI, NY_LINE);
    // They open at 8 AM New York time, which is 5:30 PM in Mumbai.
    expect(slot?.start.toISOString()).toBe('2027-07-16T12:00:00.000Z');
    expect(slot?.end.toISOString()).toBe('2027-07-16T17:00:00.000Z');
  });

  it('skips the weekend', () => {
    // Saturday 7:30 AM in Mumbai.
    const slot = bestCallTime(new Date('2027-07-17T02:00:00Z'), MUMBAI, NY_LINE);
    expect(slot?.start.toISOString()).toBe('2027-07-19T12:00:00.000Z'); // Monday 8 AM in New York
  });

  it('moves by an hour in winter, when New York is on standard time and India is not', () => {
    const slot = bestCallTime(new Date('2027-01-14T02:00:00Z'), MUMBAI, NY_LINE);
    // 8 AM in New York in January is 6:30 PM in Mumbai.
    expect(slot?.start.toISOString()).toBe('2027-01-14T13:00:00.000Z');
    expect(slot?.end.toISOString()).toBe('2027-01-14T17:00:00.000Z');
  });

  it('never suggests a time before the student wakes or after 10:30 PM', () => {
    const london: OfficeHours = { tz: 'Europe/London', days: [1, 2, 3, 4, 5], open: '09:00', close: '17:00' };
    // Thursday 11 PM in Mumbai: London is open (6:30 PM? no: 5:30 PM is closed), and the student is past 10:30 PM anyway.
    const slot = bestCallTime(new Date('2027-07-15T17:30:00Z'), MUMBAI, london);
    // Friday: London opens 9 AM = 1:30 PM in Mumbai.
    expect(slot?.start.toISOString()).toBe('2027-07-16T08:00:00.000Z');
    expect(slot?.end.toISOString()).toBe('2027-07-16T16:00:00.000Z'); // London closes at 5 PM, 9:30 PM in Mumbai
  });

  it('says there is no good time when the two never overlap', () => {
    // 8 to 9 AM in Honolulu is 11:30 PM to 12:30 AM in Mumbai.
    const honolulu: OfficeHours = { tz: 'Pacific/Honolulu', days: [0, 1, 2, 3, 4, 5, 6], open: '08:00', close: '09:00' };
    expect(bestCallTime(new Date('2027-07-15T15:30:00Z'), MUMBAI, honolulu)).toBeNull();
  });
});

describe('calls: when email is not possible', () => {
  it('the utilities playbook says who only takes calls, with a script and what to have ready', () => {
    const part = getPlaybook('utilities').noEmail!;
    expect(part.why).toBe('The electricity company only opens new accounts by phone.');
    expect(part.script.length).toBeGreaterThanOrEqual(4);
    expect(part.script.join(' ')).toContain('Social Security number');
    expect(part.script.join(' ')).toContain('deposit');
    expect(part.haveReady.length).toBeGreaterThan(0);
    // Playbooks that can be done by email have no such part.
    expect(getPlaybook('university-office').noEmail).toBeNull();
    expect(getPlaybook('bank').noEmail).toBeNull();
  });

  it('puts the call in the plan as a step the student does, and links to it only for such jobs', async () => {
    world = await makeWorld();
    const jobId = await utilitiesJob(world);
    const plan = await latestPlan(world.db, jobId);
    expect(plan.steps.map((s) => s.id)).toEqual(['ask', 'answer', 'call', 'report']);
    expect(plan.steps[2].title).toBe('You call the electricity company, with my script and the best time');
    const a = await appFor(world);
    expect(await callLink(a, jobId)).toEqual({ href: `/jobs/${jobId}/call`, note: 'The electricity company only opens new accounts by phone.', label: 'See the call plan' });

    const registrar = await createJob(world.ctx, { studentId: world.studentId, playbookId: 'university-office', goal: REGISTRAR_GOAL, answers: { backup: 'no' } });
    expect(await callLink(a, registrar)).toBeNull();
    expect(await callView(a, registrar)).toBeNull();
    expect(await callLink(a, 'job_does_not_exist')).toBeNull();
  });

  it('shows the time in both zones, the script and what to have ready', async () => {
    world = await makeWorld(); // Thursday 9:30 PM in Mumbai, noon in New York
    const jobId = await utilitiesJob(world);
    const now = await callView(await appFor(world), jobId);
    expect(now?.who).toBe('the electricity company');
    expect(now?.best).toEqual({ when: 'Now, until 10:30 PM your time', their: 'That is Thursday 12:15 PM for them.', until: 'After that it is too late in your evening.' });
    expect(now?.hoursLine).toBe('Their phone line: Monday to Friday, 8 AM to 6 PM, New York time (sample hours).');
    expect(now?.script).toEqual(getPlaybook('utilities').noEmail!.script);
    expect(now?.answers).toEqual([]);
    expect(now?.done).toBe(false);

    world.clock.set('2027-07-16T01:30:00Z'); // Friday 7:00 AM in Mumbai
    const morning = await callView(await appFor(world), jobId);
    expect(morning?.best).toEqual({ when: 'Friday at 5:30 PM your time', their: 'That is Friday 8 AM for them.', until: 'The window stays open until 10:30 PM your time.' });
  });

  it('saves the answer in the decision log and ticks the plan step in a new version, with the reason', async () => {
    world = await makeWorld();
    const { db, ctx } = world;
    const jobId = await utilitiesJob(world);
    // The first email she approved goes out now. Nothing else should ever be sent by saving a call note.
    await runUntil(ctx, world.clock.now());
    const sentBefore = (await db.query('SELECT 1 FROM outbox')).length;
    expect(sentBefore).toBe(1);
    const job = await getJob(db, jobId);
    const saved = await recordCallAnswer(ctx, job, '  They take a passport and I-20 instead of a Social Security number. The deposit is $150, refunded after a year.  ');
    expect(saved).toEqual({ ok: true });

    const log = (await listLog(db, jobId)).filter((l) => l.data?.call === true);
    expect(log.map((l) => [l.step, l.title, l.note])).toEqual([['student', 'You called and saved their answer', 'They take a passport and I-20 instead of a Social Security number. The deposit is $150, refunded after a year.']]);
    const versions = await planHistory(db, jobId);
    expect(versions.map((v) => v.version)).toEqual([1, 2]);
    expect(versions[1].reason).toBe('You called them and saved what they said.');
    expect(versions[1].steps.find((s) => s.id === 'call')?.status).toBe('done');
    expect(versions[0].steps.find((s) => s.id === 'call')?.status).toBe('todo');

    // A second note is kept too, without another plan version.
    expect(await recordCallAnswer(ctx, job, 'It takes three working days to start.')).toEqual({ ok: true });
    expect((await planHistory(db, jobId)).length).toBe(2);
    const view = await callView(await appFor(world), jobId);
    expect(view?.done).toBe(true);
    expect(view?.answers.map((x) => x.text)).toEqual(['They take a passport and I-20 instead of a Social Security number. The deposit is $150, refunded after a year.', 'It takes three working days to start.']);
    // Saving an answer sends nothing to anyone.
    expect((await db.query('SELECT 1 FROM outbox')).length).toBe(sentBefore);
    expect((await db.query("SELECT 1 FROM queue WHERE kind = 'send' AND status = 'pending'")).length).toBe(0);
  });

  it('refuses card, bank and ID numbers, an empty note and a job with no call, and saves nothing', async () => {
    world = await makeWorld();
    const { db, ctx } = world;
    const jobId = await utilitiesJob(world);
    const job = await getJob(db, jobId);
    for (const text of ['My account number is 12345678 and they said fine.', 'They asked for my SSN, it is 123-45-6789.', 'Card 4242 4242 4242 4242 on file.']) {
      const r = await recordCallAnswer(ctx, job, text);
      expect(r.ok, text).toBe(false);
      if (!r.ok) expect(r.error).toContain('I never store card, bank or ID numbers');
    }
    expect(await recordCallAnswer(ctx, job, '   ')).toEqual({ ok: false, error: 'Type or paste what they said first.' });
    expect(await recordCallAnswer(ctx, job, 'x'.repeat(2001))).toEqual({ ok: false, error: 'That is too long. Keep it to the main points.' });
    expect((await listLog(db, jobId)).filter((l) => l.data?.call === true)).toEqual([]);
    expect((await planHistory(db, jobId)).length).toBe(1);

    const registrarId = await createJob(ctx, { studentId: world.studentId, playbookId: 'university-office', goal: REGISTRAR_GOAL, answers: { backup: 'no' } });
    expect(await recordCallAnswer(ctx, await getJob(db, registrarId), 'They said yes.')).toEqual({ ok: false, error: 'This job has no call to make.' });
  });
});
