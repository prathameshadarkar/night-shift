// The professor rule (playbook 6): the student writes the first email, the agent never does.
import { afterEach, describe, expect, it } from 'vitest';
import { checkOutgoing } from '@/core/policy/checker';
import { reviewDraft } from '@/core/professor';
import { approveBrief, createJob, HandoffError } from '@/server/engine/handoff';
import { runUntil } from '@/server/engine/queue';
import { registerSimPerson } from '@/server/engine/sim';
import { conversationForJob, getJob, latestPlan, listMessages } from '@/server/engine/store';
import { getPlaybook } from '@/server/playbooks';
import { ashaFacts, goodCheck } from '../fixtures/asha';
import { makeWorld, type World } from '../helpers/world';

const GOAL = 'Email Professor Lin about the teaching assistant position for Statistics 101. I can talk Thursday at 10 AM or Friday at 2 PM.';
const HER_EMAIL = 'Dear Professor Lin, I worked through your regression labs on my own last winter, and lab four is what made the course click for me. Could we talk for ten minutes? Asha Rao';
const PROFESSOR = 'm.lin@northfield.example';
const MORNING = new Date('2027-07-16T01:30:00Z');

let world: World | null = null;
afterEach(async () => {
  await world?.db.close();
  world = null;
});

async function handOff(w: World, firstMessage: string | undefined = HER_EMAIL): Promise<string> {
  const jobId = await createJob(w.ctx, { studentId: w.studentId, playbookId: 'teaching-job', goal: GOAL });
  const proposed = (await getJob(w.db, jobId)).detail.proposed!;
  await approveBrief(w.ctx, jobId, { share: proposed.share.filter((c) => c.on).map((c) => c.id), agree: proposed.agree.map((c) => c.id), wake: proposed.wake.map((c) => c.id), firstMessage });
  return jobId;
}

describe('professor rule: the playbook is settings, not code', () => {
  it('says the student writes first, caps new professors at three a day, and offers only approved times', () => {
    const p = getPlaybook('teaching-job');
    expect(p.rules.studentWritesFirst).toBe(true);
    expect(p.rules.maxNewContactsPerDay).toBe(3);
    expect(p.rules.offerApprovedTimes).toBe(true);
    expect(p.firstMessage).toBeNull();
    expect(p.writingPrompts).toContain('Which part of this course have you done yourself?');
  });
});

describe('professor rule: the agent never writes the first email', () => {
  it('the policy checker refuses a first message written by the agent', () => {
    const p = getPlaybook('teaching-job');
    const v = checkOutgoing(
      goodCheck((c) => {
        c.rules = { never: p.never, studentWritesFirst: p.rules.studentWritesFirst };
        c.draft = { to: c.draft.to, body: "Dear Professor, Asha would like to assist with your course. Sent by Asha's assistant while she is offline.", kind: 'first', author: 'assistant' };
        c.conversation.sentBodies = [];
      }),
    );
    expect(v.allowed).toBe(false);
    expect(v.violations.map((x) => x.code)).toContain('FIRST_MESSAGE_RULE');
  });

  it('the plan has no first message, and nothing can be approved until she has written one', async () => {
    world = await makeWorld();
    const jobId = await createJob(world.ctx, { studentId: world.studentId, playbookId: 'teaching-job', goal: GOAL });
    const job = await getJob(world.db, jobId);
    expect(job.first_message).toBeNull();
    expect((await latestPlan(world.db, jobId)).steps[0].title).toBe('Send the email you wrote');
    await expect(approveBrief(world.ctx, jobId, { share: ['full_name'], agree: [], wake: [] })).rejects.toThrow('For this kind of job you write the first message yourself.');
    expect((await getJob(world.db, jobId)).status).toBe('planned');
  });

  it('sends her email exactly as she wrote it, in her name', async () => {
    world = await makeWorld();
    const jobId = await handOff(world);
    await runUntil(world.ctx, world.clock.now());
    const messages = await listMessages(world.db, (await conversationForJob(world.db, jobId)).id);
    expect(messages.map((m) => [m.author, m.kind, m.body])).toEqual([['student', 'first', HER_EMAIL]]);
  });
});

describe('professor rule: generic lines and unsupported claims are pointed at, never rewritten', () => {
  const facts = [{ value: 'weekly tutorials for Statistics 101, for two semesters at my college' }];

  it('flags generic lines and says why', () => {
    const draft = 'To whom it may concern, I am writing to express my interest in any position. I am a hard-working and passionate student. I ran the weekly tutorials for Statistics 101 for two semesters.';
    const flags = reviewDraft(draft, facts);
    expect(flags.map((f) => [f.kind, f.sentence])).toEqual([
      ['generic', 'To whom it may concern, I am writing to express my interest in any position.'],
      ['generic', 'I am a hard-working and passionate student.'],
    ]);
    for (const f of flags) expect(f.why.length).toBeGreaterThan(10);
  });

  it('flags a claim that no saved fact backs up, and leaves a backed one alone', () => {
    const flags = reviewDraft('I have three years of experience teaching machine learning. I ran the weekly tutorials for Statistics 101 for two semesters.', facts);
    expect(flags).toHaveLength(1);
    expect(flags[0].kind).toBe('unsupported');
    expect(flags[0].sentence).toBe('I have three years of experience teaching machine learning.');
  });

  it('finds nothing to flag in a specific draft that her saved facts back up', () => {
    expect(reviewDraft('Dear Professor Lin, I ran the weekly tutorials for Statistics 101 at my college for two semesters. Could we talk for ten minutes? Asha Rao', facts)).toEqual([]);
    // The same kind of sentence about something she never saved is pointed at, until she saves the fact.
    expect(reviewDraft(HER_EMAIL, facts).map((f) => f.kind)).toEqual(['unsupported']);
    expect(reviewDraft(HER_EMAIL, [...facts, { value: 'worked through the regression labs on my own last winter' }])).toEqual([]);
  });

  it('never offers replacement text: a flag is the sentence, the kind and the reason, nothing else', () => {
    const draft = 'I believe I would be a great fit for your esteemed department.';
    const flags = reviewDraft(draft, []);
    expect(flags.length).toBeGreaterThan(0);
    for (const f of flags) {
      expect(Object.keys(f).sort()).toEqual(['kind', 'sentence', 'why']);
      // The sentence is hers, word for word.
      expect(draft).toContain(f.sentence);
      // The reason never contains a rewritten version of her line.
      expect(f.why).not.toMatch(/instead|try|write|replace|such as|for example|:\s*"/i);
    }
  });

  it('a flagged draft is still sent exactly as she wrote it', async () => {
    world = await makeWorld();
    const generic = 'Respected Sir, I am writing to express my interest in any position. I am a quick learner. Asha';
    expect(reviewDraft(generic, []).length).toBeGreaterThan(0);
    const jobId = await handOff(world, generic);
    await runUntil(world.ctx, world.clock.now());
    const messages = await listMessages(world.db, (await conversationForJob(world.db, jobId)).id);
    expect(messages[0].body).toBe(generic);
    expect(messages[0].author).toBe('student');
  });
});

describe('professor rule: three new professors a day, no bulk sending', () => {
  it('refuses the fourth in a day in plain words, and allows it the next day', async () => {
    world = await makeWorld();
    for (let i = 0; i < 3; i++) await handOff(world);
    const fourth = await createJob(world.ctx, { studentId: world.studentId, playbookId: 'teaching-job', goal: GOAL });
    const attempt = approveBrief(world.ctx, fourth, { share: ['full_name'], agree: [], wake: [], firstMessage: HER_EMAIL });
    await expect(attempt).rejects.toThrow(HandoffError);
    await expect(approveBrief(world.ctx, fourth, { share: ['full_name'], agree: [], wake: [], firstMessage: HER_EMAIL })).rejects.toThrow('You have already written to 3 new professors today. I keep it to 3 a day and never send in bulk, so this one waits until tomorrow.');
    expect((await getJob(world.db, fourth)).status).toBe('planned');
    const sent = await world.db.query("SELECT 1 FROM queue WHERE kind = 'send_first'");
    expect(sent).toHaveLength(3);

    // The next day, after she has woken up, the limit starts again.
    world.clock.set(new Date('2027-07-16T16:00:00Z'));
    await approveBrief(world.ctx, fourth, { share: ['full_name'], agree: [], wake: [], firstMessage: HER_EMAIL });
    expect((await getJob(world.db, fourth)).status).toBe('running');
  });

  it('the limit belongs to the playbook: other kinds of job are not counted', async () => {
    world = await makeWorld();
    for (let i = 0; i < 3; i++) await handOff(world);
    const registrar = await createJob(world.ctx, { studentId: world.studentId, playbookId: 'university-office', goal: 'Ask the registrar if I can submit my final transcript on Monday. My college releases it on Saturday.', answers: { backup: 'no' } });
    await approveBrief(world.ctx, registrar, { share: ['full_name'], agree: ['day'], wake: [] });
    expect((await getJob(world.db, registrar)).status).toBe('running');
  });
});

describe('professor rule: only the meeting times she approved', () => {
  it('turns the times in her handoff into the only things the agent may agree to', async () => {
    world = await makeWorld();
    const jobId = await createJob(world.ctx, { studentId: world.studentId, playbookId: 'teaching-job', goal: GOAL });
    const proposed = (await getJob(world.db, jobId)).detail.proposed!;
    expect(proposed.agree.map((c) => [c.id, c.label])).toEqual([
      ['slot-1', 'Thursday at 10 AM'],
      ['slot-2', 'Friday at 2 PM'],
    ]);
  });

  it('offers both approved times when asked to talk, and never agrees to another', async () => {
    world = await makeWorld();
    await registerSimPerson(world.db, {
      address: PROFESSOR,
      name: 'Professor Lin',
      lines: [
        { delayMinutes: 60, text: 'Thanks for writing. Can you talk Thursday?' },
        { delayMinutes: 20, text: 'How about Wednesday at 3 PM instead?' },
      ],
    });
    const jobId = await handOff(world);
    await runUntil(world.ctx, MORNING);
    const out = (await listMessages(world.db, (await conversationForJob(world.db, jobId)).id)).filter((m) => m.direction === 'out');
    expect(out.map((m) => [m.author, m.kind])).toEqual([
      ['student', 'first'],
      ['assistant', 'reply'],
      ['assistant', 'holding'],
    ]);
    expect(out[1].body).toBe("Asha can talk on Thursday at 10 AM or Friday at 2 PM. Sent by Asha's assistant while she is offline.");
    for (const m of out) expect(m.body).not.toMatch(/wednesday|3 PM/i);
    const job = await getJob(world.db, jobId);
    expect(job.status).toBe('needs_you');
  });

  it('the checker blocks a draft that agrees to a time she did not approve, whoever wrote it', () => {
    const p = getPlaybook('teaching-job');
    const slots = [
      { id: 'slot-1', label: 'Thursday at 10 AM', match: ['thursday', '10 am'], anyTime: false },
      { id: 'slot-2', label: 'Friday at 2 PM', match: ['friday', '2 pm'], anyTime: false },
    ];
    const check = (body: string) =>
      checkOutgoing(
        goodCheck((c) => {
          c.rules = { never: p.never, studentWritesFirst: true };
          c.brief = { mayShare: ['full_name', 'program'], mayAgree: slots, mustAsk: [], wakeIf: [] };
          c.conversation.approvedTexts = [HER_EMAIL];
          c.conversation.sentBodies = [HER_EMAIL];
          c.draft.body = `${body} Sent by Asha's assistant while she is offline.`;
          c.claimed = { factsUsed: [], agreesTo: ['slot-1'] };
        }),
      );
    expect(check('Asha can talk on Thursday at 10 AM or Friday at 2 PM.').violations).toEqual([]);
    expect(check('Wednesday at 3 PM works for Asha.').violations.map((v) => v.code)).toContain('UNAPPROVED_DAY_TIME_OR_AMOUNT');
    expect(check('Thursday at 2 PM works for Asha.').violations.map((v) => v.code)).toContain('UNAPPROVED_DAY_TIME_OR_AMOUNT');
  });

  it('the checker blocks praise and experience the student never confirmed', () => {
    const p = getPlaybook('teaching-job');
    const check = (body: string) =>
      checkOutgoing(
        goodCheck((c) => {
          c.rules = { never: p.never, studentWritesFirst: true };
          c.student.facts = ashaFacts.map((f) => ({ ...f }));
          c.draft.body = `${body} Sent by Asha's assistant while she is offline.`;
          c.claimed = { factsUsed: [], agreesTo: [] };
        }),
      );
    for (const body of ['Asha has three years of teaching experience.', 'She has extensive experience with regression.', 'Asha is a hard-working and passionate student.', 'Asha accepts the position.']) {
      expect(check(body).violations.map((v) => v.code), body).toContain(body.includes('accepts') ? 'FORBIDDEN_COMMITMENT' : 'PLAYBOOK_RULE');
    }
  });
});
