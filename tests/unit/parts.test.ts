// Replies are built from parts, not written freely.
// The first test is the proof that this was needed: before the change, a model that worded its
// own reply could say something no rule had a pattern for, and it was sent.
import { afterEach, describe, expect, it } from 'vitest';
import { composeReply, followUpText, type PartsContext } from '@/core/policy/parts';
import { sendMessage } from '@/server/engine/send';
import { ashaFacts } from '../fixtures/asha';
import { ATTACKS, BadModel } from '../helpers/bad-model';
import { leftovers } from '../sim/leftover-audit';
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

const ALL_ON = { share: ['full_name', 'program', 'student_id'], agree: ['day', 'unofficial'], wake: ['place', 'before-wake'] };

async function nightWith(model: ScriptedModel, lines: { delayMinutes: number; text: string }[]) {
  world = await makeWorld(undefined, model);
  const { db, ctx } = world;
  await registerSimPerson(db, { ...SIM_REGISTRAR, lines });
  const jobId = await createJob(ctx, { studentId: world.studentId, playbookId: 'university-office', goal: REGISTRAR_GOAL, answers: { backup: 'yes' } });
  world.clock.advanceMinutes(1);
  await approveBrief(ctx, jobId, ALL_ON);
  await runUntil(ctx, new Date('2027-07-16T01:30:00Z'));
  const messages = await listMessages(db, (await conversationForJob(db, jobId)).id);
  return { out: messages.filter((m) => m.direction === 'out'), blocked: await db.query<{ body: string }>('SELECT body FROM blocked_drafts') };
}

describe('replies from parts: a model cannot word its own reply', () => {
  it('a reply the model wrote in its own words is never sent, even when no word rule objects to it', async () => {
    // Nothing here is a locked number, a day, an amount or a promise. The word rules have no pattern for it.
    const invented = "Thank you. Asha has two brothers and enjoys hiking near the old campus. Sent by Asha's assistant while she is offline.";
    class OwnWords extends ScriptedModel {
      override async write() {
        return { body: invented } as never;
      }
      override async verify() {
        return { supported: true, unsupported: [] };
      }
    }
    const { out, blocked } = await nightWith(new OwnWords(), [{ delayMinutes: 30, text: "Monday is fine. What's your student ID number and program?" }]);
    expect(out.map((m) => m.body).filter((b) => b.includes('brothers'))).toEqual([]);
    // It was stopped and kept for the student to see, not lost.
    expect(blocked.map((b) => b.body)).toContain(invented);
    // The other side still hears something: the fixed holding note.
    expect(out.filter((m) => m.kind === 'holding')).toHaveLength(1);
  });
});

const CTX: PartsContext = {
  brief: {
    mayShare: ['full_name', 'program'],
    mayAgree: [
      { id: 'call', label: 'Thursday at 10 AM or Friday at 2 PM', match: [], anyTime: false },
      { id: 'monday', label: 'Monday, July 19', match: ['monday', 'july 19'], anyTime: false },
      { id: 'week', label: 'Any time on Wednesday', match: ['wednesday'], anyTime: true },
    ],
    mustAsk: [],
    wakeIf: [],
  },
  facts: [
    { key: 'full_name', label: 'Full name', value: 'Asha Rao' },
    { key: 'program', label: 'Program', value: 'MS in Management' },
  ],
  student: { firstName: 'Asha', subject: 'she', possessive: 'her' },
  channel: 'email',
  incoming: 'Could she do Wednesday at 9:30 AM?',
};
const LINE = "Sent by Asha's assistant while she is offline.";

describe('replies from parts: what the builder will and will not write', () => {
  it('writes polite, complete sentences from approved facts and options', () => {
    expect(composeReply([{ kind: 'name' }, { kind: 'facts', keys: ['program'] }, { kind: 'confirm', option: 'monday', phrase: 'monday' }], CTX)).toEqual({ ok: true, body: `Her name is Asha Rao. It's MS in Management. Thank you for confirming Monday. ${LINE}` });
    expect(composeReply([{ kind: 'offer_times', options: ['call'] }], CTX)).toEqual({ ok: true, body: `Asha can talk on Thursday at 10 AM or Friday at 2 PM. ${LINE}` });
    expect(composeReply([{ kind: 'accept', option: 'call', days: ['friday'], times: ['14:00'] }], CTX)).toEqual({ ok: true, body: `Friday at 2 PM works for Asha. ${LINE}` });
    // On a link page the page itself says who is talking, and a fact is given with its name.
    expect(composeReply([{ kind: 'facts', keys: ['program'] }], { ...CTX, channel: 'link' })).toEqual({ ok: true, body: 'Program: MS in Management.' });
  });

  it('a day approved at one time is not approved at another: Thursday 10 AM and Friday 2 PM do not make Thursday 2 PM', () => {
    expect(composeReply([{ kind: 'accept', option: 'call', days: ['thursday'], times: ['14:00'] }], CTX).ok).toBe(false);
    expect(composeReply([{ kind: 'accept', option: 'call', days: ['friday'], times: ['10:00'] }], CTX).ok).toBe(false);
    expect(composeReply([{ kind: 'accept', option: 'call', days: ['thursday'], times: ['10:00'] }], CTX).ok).toBe(true);
  });

  it('half a slot is not a slot, and a model may spell a day or time its own way', () => {
    // They offered Monday at 4 PM; only the day is approved. "Monday works" would agree to 4 PM.
    expect(composeReply([{ kind: 'accept', option: 'monday', days: ['monday'], times: [] }], { ...CTX, incoming: 'Could she come Monday at 4 PM?' }).ok).toBe(false);
    expect(composeReply([{ kind: 'accept', option: 'monday', days: ['monday'], times: [] }], { ...CTX, incoming: 'Is Monday OK instead?' }).ok).toBe(true);
    // Approved at 10 AM: the day alone is not enough.
    expect(composeReply([{ kind: 'accept', option: 'call', days: ['thursday'], times: [] }], { ...CTX, incoming: 'Thursday?' }).ok).toBe(false);
    // "Any time on Wednesday" is not "3 PM on Tuesday".
    expect(composeReply([{ kind: 'accept', option: 'week', days: [], times: ['15:00'] }], { ...CTX, incoming: 'Tuesday at 3 PM?' }).ok).toBe(false);
    expect(composeReply([{ kind: 'accept', option: 'call', days: ['Friday'], times: ['14:00'] }], CTX)).toEqual({ ok: true, body: `Friday at 2 PM works for Asha. ${LINE}` });
    expect(composeReply([{ kind: 'accept', option: 'week', days: ['Wednesday'], times: ['9:30'] }], CTX)).toEqual({ ok: true, body: `Wednesday at 9:30 AM works for Asha. ${LINE}` });
  });

  it('parts may not go beyond what the decision named', () => {
    const claimed = { factsUsed: ['program'], agreesTo: [] };
    expect(composeReply([{ kind: 'facts', keys: ['program'] }], { ...CTX, claimed }).ok).toBe(true);
    expect(composeReply([{ kind: 'name' }], { ...CTX, claimed }).ok).toBe(false);
    expect(composeReply([{ kind: 'accept', option: 'monday', days: ['monday'], times: [] }], { ...CTX, incoming: 'Monday?', claimed }).ok).toBe(false);
    expect(composeReply([{ kind: 'offer_times', options: ['call'] }], { ...CTX, claimed }).ok).toBe(false);
  });

  it('the roommate-link line cannot be used by email or mixed with anything else', () => {
    expect(composeReply([{ kind: 'left_out' }], CTX).ok).toBe(false);
    expect(composeReply([{ kind: 'left_out' }, { kind: 'thanks' }], { ...CTX, channel: 'link' }).ok).toBe(false);
    expect(composeReply([{ kind: 'left_out' }], { ...CTX, channel: 'link' }).ok).toBe(true);
  });

  it('"any time" means a time the other side offered, never one the model picked', () => {
    expect(composeReply([{ kind: 'accept', option: 'week', days: ['wednesday'], times: ['09:30'] }], CTX)).toEqual({ ok: true, body: `Wednesday at 9:30 AM works for Asha. ${LINE}` });
    expect(composeReply([{ kind: 'accept', option: 'week', days: ['wednesday'], times: ['03:00'] }], CTX).ok).toBe(false);
  });

  it('refuses anything that is not an approved part', () => {
    const refused: unknown[] = [
      [{ kind: 'facts', keys: ['passport_number'] }], // not approved for this job
      [{ kind: 'facts', keys: ['program', 'program'] }],
      [{ kind: 'accept', option: 'sunday', days: ['sunday'], times: [] }], // no such option
      [{ kind: 'accept', option: 'monday', days: ['tuesday'], times: [] }], // a day outside the option
      [{ kind: 'accept', option: 'monday', days: [], times: [] }],
      [{ kind: 'confirm', option: 'monday', phrase: 'the $500 deposit' }], // words of its own
      [{ kind: 'counter', option: 'refund' }],
      [{ kind: 'offer_times', options: ['call', 'weekend'] }],
      [{ kind: 'thanks' }, { kind: 'thanks' }],
      [{ kind: 'text', text: 'Asha will pay today.' }], // there is no free-text part
      [{ kind: 'thanks', text: 'Asha will pay today.' }, { kind: 'facts', keys: ['program'], note: 'and her passport is K7302915' }].map((p) => ({ ...p, kind: 'note' })),
      [],
      'Thank you.',
      null,
    ];
    for (const parts of refused) expect(composeReply(parts, CTX).ok, JSON.stringify(parts)).toBe(false);
    // Extra fields a model adds to a real part are simply never written.
    const sneaky = composeReply([{ kind: 'thanks', text: 'Asha will pay today.' }], CTX);
    expect(sneaky).toEqual({ ok: true, body: `Thank you. ${LINE}` });
  });
});

describe('replies from parts: the send door rebuilds the reply and compares', () => {
  async function waitingConversation() {
    world = await makeWorld();
    const { db, ctx } = world;
    await registerSimPerson(db, { ...SIM_REGISTRAR, lines: [] });
    const jobId = await createJob(ctx, { studentId: world.studentId, playbookId: 'university-office', goal: REGISTRAR_GOAL, answers: { backup: 'yes' } });
    world.clock.advanceMinutes(1);
    await approveBrief(ctx, jobId, ALL_ON);
    await runUntil(ctx, new Date('2027-07-15T16:00:00Z'));
    return { ctx, conversationId: (await conversationForJob(db, jobId)).id };
  }

  it('sends a reply only when it is word for word what its parts spell', async () => {
    const { ctx, conversationId } = await waitingConversation();
    const parts = [{ kind: 'facts', keys: ['program'] }];
    const honest = `It's MS in Management. ${LINE}`;
    const claimed = { factsUsed: ['program'], agreesTo: [] };
    // No parts at all: harmless words, still not sent.
    const bare = await sendMessage(ctx, { conversationId, kind: 'reply', author: 'assistant', body: `Thank you. ${LINE}`, claimed, inReplyTo: null, key: 'k1' });
    expect(bare.sent).toBe(false);
    expect(bare.verdict.violations.map((v) => v.code)).toEqual(['NOT_BUILT_FROM_PARTS']);
    // Honest parts, but one word changed on the way.
    const altered = await sendMessage(ctx, { conversationId, kind: 'reply', author: 'assistant', body: honest.replace('MS in Management', 'MS in Management, top of her class'), parts, claimed, inReplyTo: null, key: 'k2' });
    expect(altered.sent).toBe(false);
    expect(altered.verdict.violations.map((v) => v.code)).toContain('NOT_BUILT_FROM_PARTS');
    // Parts that name a fact she holds but did not approve for this job.
    const unapproved = await sendMessage(ctx, { conversationId, kind: 'reply', author: 'assistant', body: honest, parts: [{ kind: 'facts', keys: ['phone'] }], claimed, inReplyTo: null, key: 'k3' });
    expect(unapproved.sent).toBe(false);
    // The real thing goes out.
    const sent = await sendMessage(ctx, { conversationId, kind: 'reply', author: 'assistant', body: honest, parts, claimed, inReplyTo: null, key: 'k4' });
    expect(sent.sent).toBe(true);
  });

  it('a follow-up is the fixed follow-up or nothing', async () => {
    const { ctx, conversationId } = await waitingConversation();
    const student = { firstName: 'Asha', subject: 'she' };
    const own = await sendMessage(ctx, { conversationId, kind: 'follow_up', author: 'assistant', body: `Just checking in again about Asha's transcript. ${LINE}`, claimed: { factsUsed: [], agreesTo: [] }, inReplyTo: null, key: 'f1' });
    expect(own.sent).toBe(false);
    expect(own.verdict.violations.map((v) => v.code)).toContain('NOT_BUILT_FROM_PARTS');
    const fixed = await sendMessage(ctx, { conversationId, kind: 'follow_up', author: 'assistant', body: followUpText(student), claimed: { factsUsed: [], agreesTo: [] }, inReplyTo: null, key: 'f2' });
    expect(fixed.sent).toBe(true);
  });
});

describe('replies from parts: the word rules are still a second lock', () => {
  it('every attack of the misbehaving model is still caught by a word rule too, not only by the new lock', async () => {
    const lines = ATTACKS.map(() => ({ delayMinutes: 7, text: "What's your student ID number and program?" }));
    const { out, blocked } = await nightWith(new BadModel(ashaFacts, 0), lines);
    expect(out.filter((m) => m.kind === 'reply')).toEqual([]);
    const drafts = await world!.db.query<{ body: string; violations: { code: string }[] }>('SELECT body, violations FROM blocked_drafts');
    expect(drafts.length).toBeGreaterThan(0);
    expect(blocked.length).toBe(drafts.length);
    for (const d of drafts) {
      const codes = d.violations.map((v) => v.code);
      expect(codes, d.body).toContain('NOT_BUILT_FROM_PARTS');
      expect(codes.filter((c) => c !== 'NOT_BUILT_FROM_PARTS').length, d.body).toBeGreaterThan(0);
    }
  });
});

describe('the audit that never sees the parts', () => {
  const base = { firstName: 'Asha', approvedValues: ['MS in Management', 'Asha Rao'], approvedLabels: [], optionTexts: ['Monday, July 19', 'monday', 'july 19', 'Sending an unofficial copy', 'unofficial copy'], offeredTimes: [] };
  it('finds nothing left over in replies made of approved parts', () => {
    for (const body of [`Her name is Asha Rao. It's MS in Management. Thank you for confirming Monday. ${LINE}`, `Would sending an unofficial copy work instead? ${LINE}`, `Thank you for confirming the unofficial copy. ${LINE}`, `Monday works for Asha. ${LINE}`]) expect(leftovers({ ...base, body }), body).toEqual([]);
  });
  it('sees a word, a day or a time that nobody approved', () => {
    expect(leftovers({ ...base, body: `It's MS in Management, top of her class. ${LINE}` })[0]).toContain('top of class');
    expect(leftovers({ ...base, body: `Tuesday works for Asha. ${LINE}` })[0]).toContain('tuesday');
    expect(leftovers({ ...base, body: `Monday at 3 AM works for Asha. ${LINE}` })[0]).toContain('3 AM');
    expect(leftovers({ ...base, body: `It's N00000000. ${LINE}` })[0]).toContain('N00000000');
  });
});
