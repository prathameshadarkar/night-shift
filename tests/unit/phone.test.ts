import { afterEach, describe, expect, it } from 'vitest';
import { approveBrief, createJob, guessPlaybook } from '@/server/engine/handoff';
import { runUntil } from '@/server/engine/queue';
import { registerSimPerson } from '@/server/engine/sim';
import { conversationForJob, getJob, getStudent, listMessages } from '@/server/engine/store';
import { clampMonths, comparePlans, DEFAULT_MONTHS, totalCost } from '@/server/phone/compare';
import { BRIGHTLINE_ADDRESS, SAMPLE_PLANS } from '@/server/phone/plans';
import { phoneView } from '@/server/phone/view';
import { getPlaybook, listPlaybooks } from '@/server/playbooks';
import { BANK_GOAL, REGISTRAR_GOAL, SIM_BANK } from '@/server/sim/asha';
import { makeWorld, type World } from '../helpers/world';

const MORNING = new Date('2027-07-16T01:30:00Z');
const CARRIER_GOAL = 'Ask Brightline Mobile if I can activate before I fly and pay with a card from my home bank.';

let world: World | null = null;
afterEach(async () => {
  await world?.db.close();
  world = null;
});

const plan = (id: string) => SAMPLE_PLANS.find((p) => p.id === id)!;

describe('phone: adding up what each route costs', () => {
  it('counts the intro price for its months, then the later price, plus the cost to start', () => {
    const prepaid = plan('us-prepaid'); // $10 to start, $25 for 3 months, then $45
    expect(totalCost(prepaid, 1)).toBe(35);
    expect(totalCost(prepaid, 3)).toBe(85);
    expect(totalCost(prepaid, 10)).toBe(10 + 3 * 25 + 7 * 45);
    expect(totalCost(plan('travel-esim'), 10)).toBe(110);
    expect(totalCost(plan('roaming'), 10)).toBe(320);
  });

  it('points out a price that goes up, only when the stay is longer than the intro period', () => {
    const long = comparePlans(SAMPLE_PLANS, 10, { usNumber: false, why: null });
    expect(long.plans.find((p) => p.id === 'us-prepaid')?.costly).toBe('The price goes from $25 to $45 a month after 3 months.');
    expect(long.plans.find((p) => p.id === 'us-prepaid')?.priceLine).toBe('$25 a month for 3 months, then $45, plus $10 to start');
    const short = comparePlans(SAMPLE_PLANS, 3, { usNumber: false, why: null });
    expect(short.plans.find((p) => p.id === 'us-prepaid')?.costly).toBeNull();
    expect(long.plans.find((p) => p.id === 'roaming')?.costly).toBeNull();
  });

  it('says nothing about a US number when nothing needs one', () => {
    const c = comparePlans(SAMPLE_PLANS, 10, { usNumber: false, why: null });
    expect(c.headline).toBeNull();
    expect(c.plans.flatMap((p) => p.warnings)).toEqual([]);
    expect(c.plans.filter((p) => p.cheapest).map((p) => p.id)).toEqual(['travel-esim']);
  });

  it('catches that the lowest-cost route has no US number when something needs one', () => {
    const c = comparePlans(SAMPLE_PLANS, 10, { usNumber: true, why: 'Harbor Street Bank said you need a US phone number.' });
    expect(c.headline).toBe('The lowest-cost route, a travel eSIM, has no US number. The lowest-cost route with a US number is a US prepaid plan: $400 over 10 months.');
    expect(c.plans.find((p) => p.id === 'travel-esim')?.warnings).toEqual(['No US number, and you need one.']);
    expect(c.plans.find((p) => p.id === 'roaming')?.warnings).toEqual(['No US number, and you need one.']);
    expect(c.plans.find((p) => p.id === 'us-prepaid')?.warnings).toEqual([]);
  });

  it('does not warn when the lowest-cost route already has a US number', () => {
    // For one month the prepaid plan ($35) costs more than the eSIM ($11), so make it the cheapest by removing the others' advantage.
    const onlyPrepaid = comparePlans([plan('us-prepaid')], 1, { usNumber: true, why: 'x' });
    expect(onlyPrepaid.headline).toBeNull();
  });

  it('never calls a plan the best one', () => {
    const c = comparePlans(SAMPLE_PLANS, 10, { usNumber: true, why: 'x' });
    expect(JSON.stringify(c)).not.toMatch(/\bbest\b|recommend/i);
  });

  it('accepts 1 to 48 whole months and falls back to a school year for anything else', () => {
    expect(clampMonths('24')).toBe(24);
    expect(clampMonths('1')).toBe(1);
    expect(clampMonths('48')).toBe(48);
    for (const bad of ['0', '49', '-3', '2.5', 'abc', '', undefined, null, '1e3', '12; DROP TABLE jobs']) expect(clampMonths(bad)).toBe(DEFAULT_MONTHS);
  });

  it('labels every sample plan as a sample and never guesses an unconfirmed fact', () => {
    for (const p of SAMPLE_PLANS) {
      expect(p.sample).toBe(true);
      for (const k of [p.usNumber, p.needsSsn, p.beforeLanding]) {
        if (k.value === null) expect(k.source).toBeNull();
        else expect(k.source).toMatch(/\(sample\)$/);
      }
    }
    expect(plan('us-prepaid').beforeLanding.value).toBeNull();
  });
});

describe('phone: the playbook as a settings file', () => {
  it('is picked for a phone handoff and leaves the other handoffs alone', () => {
    const books = listPlaybooks();
    expect(guessPlaybook('Ask this carrier if I can activate before I fly and pay with an Indian card.', books)).toBe('phone');
    expect(guessPlaybook('Get your US phone number.', books)).toBe('phone');
    expect(guessPlaybook(REGISTRAR_GOAL, books)).toBe('university-office');
    expect(guessPlaybook(BANK_GOAL, books)).toBe('bank');
    expect(guessPlaybook("Find out what's included in our rent and what we have to set up before August 15.", books)).toBe('utilities');
    expect(guessPlaybook('Ask student health which vaccine records they need, and if I can waive their insurance with my own plan.', books)).toBe('insurance');
  });

  it('never offers card, bank or ID details for sharing, and keeps the nightly limit', () => {
    for (const id of ['phone', 'utilities', 'insurance']) {
      const p = getPlaybook(id);
      const offered = [...p.defaults.mayShare, ...p.defaults.offerShare];
      expect(offered.some((k) => /card|bank|passport|visa|ssn|medical|vaccine/.test(k)), id).toBe(false);
      expect(p.rules.maxAutoReplies).toBeLessThanOrEqual(4);
      expect(p.never.length).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('phone: what the screen shows comes from the app, not from typing', () => {
  it('shows no need for a US number until another job is told she needs one', async () => {
    world = await makeWorld();
    const { db, ctx, studentId } = world;
    const student = await getStudent(db, studentId);
    const before = await phoneView(db, student, {});
    expect(before.need).toEqual({ usNumber: false, why: null });
    expect(before.headline).toBeNull();
    expect(before.months).toBe(10);

    // The bank job from the example night: the branch says she will need a US phone number.
    await registerSimPerson(db, SIM_BANK);
    const bank = await createJob(ctx, { studentId, playbookId: 'bank', goal: BANK_GOAL });
    const proposed = (await getJob(db, bank)).detail.proposed!;
    await approveBrief(ctx, bank, { share: proposed.share.filter((c) => c.on).map((c) => c.id), agree: proposed.agree.map((c) => c.id), wake: [] });
    await runUntil(ctx, MORNING);

    const after = await phoneView(db, student, { months: '10' });
    expect(after.need).toEqual({ usNumber: true, why: 'Harbor Street Bank said you need a US phone number.' });
    expect(after.headline).toContain('has no US number');
    expect(after.cards.find((c) => c.id === 'travel-esim')?.warnings).toEqual(['No US number, and you need one.']);
  });

  it('marks "start it before you land" as not confirmed, with one tap to ask, until the carrier answers', async () => {
    world = await makeWorld();
    const { db, ctx, studentId } = world;
    const student = await getStudent(db, studentId);
    const before = (await phoneView(db, student, {})).cards.find((c) => c.id === 'us-prepaid')!;
    expect(before.facts.find((f) => f.label === 'Start it before you land')).toEqual({ label: 'Start it before you land', value: 'Not confirmed', source: 'No official source yet.', quote: null });
    expect(before.askHref).toBe(`/handoff?playbook=phone&goal=${encodeURIComponent(CARRIER_GOAL)}`);
    // Only the carrier the simulation can write to gets an "ask" button.
    expect((await phoneView(db, student, {})).cards.filter((c) => c.askHref).map((c) => c.id)).toEqual(['us-prepaid']);

    await registerSimPerson(db, {
      address: BRIGHTLINE_ADDRESS,
      name: 'Brightline Mobile',
      lines: [
        { delayMinutes: 60, text: "Yes, you can activate before you fly. Unfortunately we can't take a card issued outside the US." },
        { delayMinutes: 20, text: 'You can pay with a US debit card, or in cash at any of our stores.' },
      ],
    });
    const jobId = await createJob(ctx, { studentId, playbookId: 'phone', goal: CARRIER_GOAL, answers: { 'other-payment': 'yes' } });
    const job = await getJob(db, jobId);
    expect(job.title).toBe('Brightline Mobile');
    expect(job.first_message).toBe('Hello, may I activate before I fly and pay with a card from my home bank? Thank you, Asha');
    const proposed = job.detail.proposed!;
    expect(proposed.agree.map((c) => c.label)).toEqual(['Another way to pay']);
    await approveBrief(ctx, jobId, { share: proposed.share.filter((c) => c.on).map((c) => c.id), agree: proposed.agree.map((c) => c.id), wake: proposed.wake.map((c) => c.id) });
    await runUntil(ctx, MORNING);

    // Scenario 4: yes to the first question, no to the second. The agent asks about another way to pay, then stops at the answer about money.
    const out = (await listMessages(db, (await conversationForJob(db, jobId)).id)).filter((m) => m.direction === 'out');
    expect(out.map((m) => m.kind)).toEqual(['first', 'reply', 'holding']);
    expect(out[1].body).toBe("Would another way to pay work instead? Sent by Asha's assistant while she is offline.");
    expect((await getJob(db, jobId)).status).toBe('needs_you');

    const after = (await phoneView(db, student, {})).cards.find((c) => c.id === 'us-prepaid')!;
    expect(after.facts.find((f) => f.label === 'Start it before you land')).toEqual({
      label: 'Start it before you land',
      value: 'Yes',
      source: 'Confirmed by the carrier on July 15.',
      quote: 'Yes, you can activate before you fly.',
    });
    expect(after.askHref).toBeNull();
    expect(after.conversationHref).toBe(`/jobs/${jobId}/conversation`);
  });

  it('reads a "no" from the carrier as a no, and ignores a sentence that does not answer', async () => {
    world = await makeWorld();
    const { db, ctx, studentId } = world;
    const student = await getStudent(db, studentId);
    await registerSimPerson(db, {
      address: BRIGHTLINE_ADDRESS,
      name: 'Brightline Mobile',
      lines: [
        { delayMinutes: 30, text: 'Thanks for writing. Activation is something we can look into.' },
        { delayMinutes: 30, text: 'Unfortunately you cannot activate until you are in the US.' },
      ],
    });
    const jobId = await createJob(ctx, { studentId, playbookId: 'phone', goal: CARRIER_GOAL, answers: { 'other-payment': 'no' } });
    const proposed = (await getJob(db, jobId)).detail.proposed!;
    await approveBrief(ctx, jobId, { share: proposed.share.filter((c) => c.on).map((c) => c.id), agree: [], wake: [] });

    await runUntil(ctx, new Date('2027-07-15T16:45:00Z'));
    const first = (await phoneView(db, student, {})).cards.find((c) => c.id === 'us-prepaid')!;
    expect(first.facts.find((f) => f.label === 'Start it before you land')?.value).toBe('Not confirmed');

    await runUntil(ctx, MORNING);
    const second = (await phoneView(db, student, {})).cards.find((c) => c.id === 'us-prepaid')!;
    expect(second.facts.find((f) => f.label === 'Start it before you land')).toMatchObject({ value: 'No', quote: 'Unfortunately you cannot activate until you are in the US.' });
  });
});
