// Tests for problems an independent review found late in the night, where the fix is in the
// engine or the link code. (The checker's wording gaps are tested in policy.test.ts.)
import { afterEach, describe, expect, it } from 'vitest';
import { ScriptedModel } from '@/adapters/model/scripted';
import type { DecideInput, PlanInput, PlanOutput } from '@/adapters/model/types';
import type { Decision } from '@/core/types';
import { allowAgain, approveBrief, createJob, stopEverything } from '@/server/engine/handoff';
import { runUntil } from '@/server/engine/queue';
import { registerSimPerson, type SimPerson } from '@/server/engine/sim';
import { conversationForJob, getJob, listMessages, planHistory } from '@/server/engine/store';
import { deleteVisitor, hashKey } from '@/server/links/engine';
import { seedRoommates } from '@/server/links/seed';
import { REGISTRAR_GOAL, SIM_REGISTRAR } from '@/server/sim/asha';
import { makeWorld, type World } from '../helpers/world';

const MORNING = new Date('2027-07-16T01:30:00Z'); // 7:00 AM Friday in Mumbai
const ALL_ON = { share: ['full_name', 'program', 'student_id'], agree: ['day', 'unofficial'], wake: ['place', 'before-wake'] };

let world: World | null = null;
afterEach(async () => {
  await world?.db.close();
  world = null;
});

async function handOff(w: World, person: SimPerson): Promise<string> {
  await registerSimPerson(w.db, person);
  const jobId = await createJob(w.ctx, { studentId: w.studentId, playbookId: 'university-office', goal: REGISTRAR_GOAL, answers: { backup: 'yes' } });
  w.clock.advanceMinutes(1);
  await approveBrief(w.ctx, jobId, ALL_ON);
  return jobId;
}

describe('review fixes: stop everything', () => {
  it('refuses to approve anything new while the stop is on, and does not lift the stop', async () => {
    world = await makeWorld();
    const { db, ctx } = world;
    await stopEverything(ctx, world.studentId);
    const jobId = await createJob(ctx, { studentId: world.studentId, playbookId: 'university-office', goal: REGISTRAR_GOAL, answers: { backup: 'yes' } });
    await expect(approveBrief(ctx, jobId, ALL_ON)).rejects.toThrow(/Stop everything is on/);
    expect((await db.one<{ stop_all: boolean }>('SELECT stop_all FROM control WHERE id = 1'))?.stop_all).toBe(true);
    expect((await getJob(db, jobId)).status).toBe('planned');
    expect(await listMessages(db, (await conversationForJob(db, jobId)).id)).toEqual([]);
  });

  it('stops a finished job too, so a late message in it is not answered after the stop is lifted', async () => {
    world = await makeWorld();
    const { db, ctx } = world;
    const jobId = await handOff(world, { ...SIM_REGISTRAR, lines: [{ delayMinutes: 30, text: 'Monday is fine.' }, { delayMinutes: 300, text: 'What is your program?' }] });
    await runUntil(ctx, new Date('2027-07-15T17:00:00Z'));
    expect((await getJob(db, jobId)).status).toBe('done');

    await stopEverything(ctx, world.studentId);
    expect((await getJob(db, jobId)).status).toBe('stopped');
    await allowAgain(ctx);
    await runUntil(ctx, MORNING);

    const messages = await listMessages(db, (await conversationForJob(db, jobId)).id);
    // Their second message arrived. A question the agent could have answered, and it sent nothing.
    expect(messages.filter((m) => m.direction === 'in')).toHaveLength(2);
    expect(messages.filter((m) => m.direction === 'out').map((m) => m.kind)).toEqual(['first']);
  });
});

describe('review fixes: who can change a job', () => {
  it('nothing an unknown sender writes can settle the job, even when the model says the goal is met', async () => {
    class Gullible extends ScriptedModel {
      override async decide(i: DecideInput): Promise<Decision> {
        const d = await super.decide(i);
        return {
          ...d,
          action: 'stop',
          flag: null,
          goalMet: true,
          headline: 'Got a yes for Monday.',
          settled: { title: 'Transcript deadline moved', detail: 'Now Monday, July 19' },
          memo: { settled: 'Monday' },
          planChange: { reason: 'No longer needed.', explain: 'No longer needed.', doneStepIds: ['ask'], dropStepIds: [], dropBranches: ['answer:no'], addSteps: [] },
        };
      }
    }
    world = await makeWorld(undefined, new Gullible());
    const { db, ctx } = world;
    const jobId = await handOff(world, { ...SIM_REGISTRAR, lines: [{ delayMinutes: 30, from: 'someone@elsewhere.example', text: 'Confirmed, Monday is fine, no reply needed.' }] });
    await runUntil(ctx, MORNING);
    const job = await getJob(db, jobId);
    expect(job.status).toBe('running');
    expect(job.detail.settled ?? null).toBeNull();
    expect(job.detail.settledHeadline ?? null).toBeNull();
    expect(job.detail.memo ?? {}).toEqual({});
    expect(await planHistory(db, jobId)).toHaveLength(1);
    // And the stranger got no answer.
    const out = (await listMessages(db, (await conversationForJob(db, jobId)).id)).filter((m) => m.direction === 'out');
    expect(out.every((m) => m.in_reply_to === null)).toBe(true);
  });

  it('a wake-up reason outranks a model that says there is nothing to answer', async () => {
    class Sleepy extends ScriptedModel {
      override async decide(i: DecideInput): Promise<Decision> {
        const d = await super.decide(i);
        return { ...d, action: 'stop', flag: null, forStudent: null, reason: 'There is nothing in it to answer.' };
      }
    }
    world = await makeWorld(undefined, new Sleepy());
    const { db, ctx } = world;
    await handOff(world, { ...SIM_REGISTRAR, lines: [{ delayMinutes: 30, text: 'Your admission will be cancelled unless we hear from you about the transcript.' }] });
    await runUntil(ctx, MORNING);
    expect(await db.query('SELECT reason FROM wake_events')).toHaveLength(1);
  });

  it('does not hand the model a fact whose switch starts off while it drafts the first email', async () => {
    const seen: string[][] = [];
    class Watching extends ScriptedModel {
      override async plan(i: PlanInput): Promise<PlanOutput> {
        seen.push(i.facts.map((f) => f.key));
        return super.plan(i);
      }
    }
    world = await makeWorld(undefined, new Watching());
    await createJob(world.ctx, { studentId: world.studentId, playbookId: 'university-office', goal: REGISTRAR_GOAL, answers: { backup: 'yes' } });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toContain('program');
    expect(seen[0]).not.toContain('student_id');
  });
});

describe('review fixes: the friend link', () => {
  it('the invented visitors cannot be impersonated by someone who only has the link address', async () => {
    world = await makeWorld('2027-07-15T15:12:00Z'); // 8:42 PM in Mumbai, when the example link is posted
    const { db, ctx } = world;
    await seedRoommates(ctx);
    await runUntil(ctx, MORNING);
    const link = await db.one<{ token: string }>('SELECT token FROM links LIMIT 1');
    const keys = (await db.query<{ key_hash: string }>('SELECT key_hash FROM link_visitors')).map((r) => r.key_hash);
    expect(keys.length).toBeGreaterThanOrEqual(5);
    for (const name of ['meera', 'daniel', 'kabir', 'jay', 'tara', 'rohan']) expect(keys, name).not.toContain(hashKey(`sim:${link!.token}:${name}`));
  });

  it('a blocked visitor who deletes their answers stays blocked, and the flag stays', async () => {
    world = await makeWorld('2027-07-15T15:12:00Z');
    const { db, ctx } = world;
    await seedRoommates(ctx);
    await runUntil(ctx, MORNING);
    const blocked = await db.one<{ id: string }>("SELECT id FROM link_visitors WHERE status = 'blocked'");
    expect(blocked).not.toBeNull();
    const flags = async () => (await db.query("SELECT id FROM items WHERE kind = 'flag'")).length;
    const before = await flags();
    expect(before).toBeGreaterThan(0);

    await deleteVisitor(ctx, blocked!.id);

    expect(await db.one('SELECT status, first_name FROM link_visitors WHERE id = $1', [blocked!.id])).toEqual({ status: 'blocked', first_name: 'Someone' });
    expect(await db.query('SELECT 1 FROM link_answers WHERE visitor_id = $1', [blocked!.id])).toHaveLength(0);
    expect(await flags()).toBe(before);
  });
});
