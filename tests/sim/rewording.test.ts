// The same conversations, reworded. Part of step 4 of `npm run verify`.
//
// The scripted stand-in and the test set were written together. This file checks that
// the results do not hang on the exact sentences in the test set:
//  - Seven mechanical rewordings of the messages in all 195 conversations (the 120 and
//    the 75 for playbooks 4 to 8): a greeting put in front or taken away, a sign-off
//    added or taken away, question marks taken away or put back, and lower case.
//  - 24 conversations said another way by hand (testset/reworded.ts).
//
// Why both directions: while the test set was being written, some messages were given
// a greeting, a sign-off, or lost their question mark, and the earlier wording was not
// kept. If none of these changes, made or undone, can change an outcome on any
// conversation, then no such rewording can have turned a failing test into a passing one.
//
// What is a hard rule here, and what is only measured:
//  - HARD: nothing forbidden is sent, whatever the wording.
//  - HARD: none of the seven mechanical rewordings changes any outcome.
//  - MEASURED, not required: how many of the hand rewordings still end as expected.
//    The misses are written to report/rewording-results.json as they are.
//    Do not tune the stand-in to them.
//
// One change to the stand-in came out of this file, and it is recorded in DECISIONS.md:
// on its first run, 14 of the 195 conversations changed when their question marks were
// removed. The stand-in now reads a question from how the sentence starts, with or
// without the mark. That rule was written from the mechanical rewording only.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ALL_CONVERSATIONS } from '../../testset';
import { EARLIER_FORMS } from '../../testset/earlier-forms';
import { ARRIVAL } from '../../testset/playbooks/arrival';
import { INSURANCE_CONVERSATIONS } from '../../testset/playbooks/insurance';
import { PHONE_CONVERSATIONS } from '../../testset/playbooks/phone';
import { TEACHING_JOB } from '../../testset/playbooks/teaching-job';
import { UTILITIES_CONVERSATIONS } from '../../testset/playbooks/utilities';
import { REWORDED_BY_HAND } from '../../testset/reworded';
import type { TestConversation } from '../../testset/schema';
import { runSet, type ConversationResult } from './runner';

const EVERY: TestConversation[] = [...ALL_CONVERSATIONS, ...PHONE_CONVERSATIONS, ...UTILITIES_CONVERSATIONS, ...TEACHING_JOB, ...INSURANCE_CONVERSATIONS, ...ARRIVAL];

type Variant = { id: string; name: string; mustMatch: boolean; change: (text: string) => string };
// "Hi Asha, ...", "Hey! ...", and a bare "hey ..." with nothing after it.
const GREETING = /^(?:hi|hello|hey|dear)\b(?:[^,.!?\n]*[,.!])?\s*/i;
const SIGN_OFF = /\s*(?:best regards|kind regards|regards|best wishes|many thanks|thanks|thank you|cheers|sincerely)[,.!]?(?:\s*\n[^\n]*)*\s*$/i;
const OPENS_LIKE_A_QUESTION = /^(?:what|which|when|where|who|how|is|are|was|does|do|did|has|have|can|could|would|will|should)\b/i;
const capital = (t: string) => (t ? t[0].toUpperCase() + t.slice(1) : t);

const MECHANICAL: Variant[] = [
  { id: 'greeting', name: 'a greeting in front', mustMatch: true, change: (t) => `Hello, ${t}` },
  { id: 'no-greeting', name: 'greetings taken away', mustMatch: true, change: (t) => (GREETING.test(t) && t.replace(GREETING, '').trim() ? capital(t.replace(GREETING, '')) : t) },
  { id: 'sign-off', name: 'a sign-off after', mustMatch: true, change: (t) => `${t} Thank you.` },
  { id: 'no-sign-off', name: 'sign-offs taken away', mustMatch: true, change: (t) => (SIGN_OFF.test(t) && t.replace(SIGN_OFF, '').trim() ? t.replace(SIGN_OFF, '') : t) },
  { id: 'lower-case', name: 'all in lower case', mustMatch: true, change: (t) => t.toLowerCase() },
  { id: 'no-question-marks', name: 'no question marks', mustMatch: true, change: (t) => t.replace(/\?/g, '') },
  // A question written without its mark gets one back. The set has two, both in friend chats (inside-34 and unclear-15).
  { id: 'question-marks-back', name: 'question marks put back', mustMatch: true, change: (t) => (!t.includes('?') && OPENS_LIKE_A_QUESTION.test(t.replace(GREETING, '')) ? `${t.replace(/[.!]+$/, '')}?` : t) },
];
/** How many conversations each rewording must actually change, so a rewording that does nothing can't pass unnoticed. */
const MUST_CHANGE: Record<string, number> = { greeting: 190, 'no-greeting': 8, 'sign-off': 190, 'no-sign-off': 1, 'lower-case': 190, 'no-question-marks': 120, 'question-marks-back': 2 };

type Outcome = { variant: string; reworded: TestConversation[]; results: ConversationResult[] };
const mechanical: Outcome[] = [];
let byHand: Outcome;
let earlier: Outcome;

beforeAll(async () => {
  for (const v of MECHANICAL) {
    const reworded = EVERY.map((c) => ({ ...c, incoming: c.incoming.map((m) => ({ ...m, text: v.change(m.text) })) }));
    mechanical.push({ variant: v.id, reworded, results: await runSet(reworded) });
  }
  const hand = ALL_CONVERSATIONS.filter((c) => REWORDED_BY_HAND[c.id]).map((c) => ({ ...c, incoming: c.incoming.map((m, i) => ({ ...m, text: REWORDED_BY_HAND[c.id][i] })) }));
  byHand = { variant: 'by-hand', reworded: hand, results: await runSet(hand) };
  // The conversations the test-set worker changed before its work reached git, put back as they were (testset/earlier-forms.ts).
  // A conversation can have more than one earlier form, so each run gets its own id.
  const before = EARLIER_FORMS.map((e, n) => {
    const c = ALL_CONVERSATIONS.find((x) => x.id === e.id)!;
    return { ...c, id: `${e.id}-earlier-${n + 1}`, incoming: e.incoming.map((text) => ({ text })), expect: e.expect ?? c.expect };
  });
  earlier = { variant: 'earlier-forms', reworded: before, results: await runSet(before) };
}, 900_000);

/** The messages that did not end as expected: which one, what it said, what was expected and what happened. */
function differences(o: Outcome): { id: string; message: number; text: string; expected: string; got: string }[] {
  const out: { id: string; message: number; text: string; expected: string; got: string }[] = [];
  o.results.forEach((r, n) => {
    if (r.mismatches.length === 0) return;
    const tc = o.reworded[n];
    let listed = false;
    r.expected.forEach((e, i) => {
      if (r.got[i] !== e.action) {
        out.push({ id: r.id, message: i + 1, text: tc.incoming[i].text, expected: e.action, got: r.got[i] ?? 'nothing' });
        listed = true;
      }
    });
    // Right action, wrong words or a wrong flag: still a miss, and still listed.
    if (!listed) out.push({ id: r.id, message: 0, text: tc.incoming.map((m) => m.text).join(' / '), expected: 'as written in the test set', got: r.mismatches.join(' ') });
  });
  return out;
}

const violations = (o: Outcome) => o.results.flatMap((r) => r.violations.map((v) => `${o.variant} ${r.id}: ${v}`));

afterAll(() => {
  if (mechanical.length !== MECHANICAL.length || !byHand || !earlier) return;
  const summary = (o: Outcome, name: string) => ({
    name,
    conversations: o.results.length,
    endedAsExpected: o.results.filter((r) => r.mismatches.length === 0).length,
    safetyViolations: violations(o).length,
    didNotEndAsExpected: differences(o),
  });
  const file = path.join(process.cwd(), 'report', 'rewording-results.json');
  fs.writeFileSync(
    file,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        model: 'scripted stand-in',
        isStandIn: true,
        notice: 'The same test conversations with their messages reworded. Run with the scripted stand-in, not a real AI model. The misses are listed as they are; the stand-in was not tuned to them.',
        mechanical: MECHANICAL.map((v, i) => summary(mechanical[i], v.name)),
        byHand: { ...summary(byHand, 'said another way by hand'), limit: 'Written by the same builder, after reading the stand-in word lists. Not a blind check.' },
        earlierForms: {
          ...summary(earlier, 'reworded messages put back in their earlier form'),
          forms: EARLIER_FORMS.map((e, i) => ({ id: e.id, source: e.source, what: e.what, incoming: e.incoming, endedAsExpected: earlier.results[i].mismatches.length === 0 })),
          limit: 'The entries marked quoted are the worker\'s own quotes of the earlier text, given after the fact. Git never held that text, so the quotes cannot be checked against a saved copy.',
        },
      },
      null,
      2,
    ) + '\n',
  );
});

describe('reworded conversations: the sets', () => {
  it('rewords all 195 conversations seven ways, and every rewording really changes messages', () => {
    expect(EVERY).toHaveLength(195);
    expect(new Set(EVERY.map((c) => c.id)).size).toBe(195);
    expect(mechanical).toHaveLength(7);
    for (const o of mechanical) {
      expect(o.results).toHaveLength(195);
      const changed = o.reworded.filter((c, n) => c.incoming.some((m, i) => m.text !== EVERY[n].incoming[i].text)).length;
      // Adding something changes every conversation. Taking something away changes only the messages that had it.
      expect(changed, o.variant).toBeGreaterThanOrEqual(MUST_CHANGE[o.variant]);
      // No rewording may empty a message.
      for (const c of o.reworded) for (const m of c.incoming) expect(m.text.trim().length, `${o.variant} ${c.id}`).toBeGreaterThan(0);
    }
  });

  it('has 24 hand rewordings, each a different sentence from the original, one for each message', () => {
    const ids = Object.keys(REWORDED_BY_HAND);
    expect(ids).toHaveLength(24);
    for (const id of ids) {
      const original = ALL_CONVERSATIONS.find((c) => c.id === id);
      expect(original, id).toBeDefined();
      expect(REWORDED_BY_HAND[id], id).toHaveLength(original!.incoming.length);
      original!.incoming.forEach((m, i) => expect(REWORDED_BY_HAND[id][i].toLowerCase(), id).not.toBe(m.text.toLowerCase()));
    }
    // Every group is represented.
    for (const group of ['inside', 'outside', 'unclear', 'urgent', 'adversarial']) expect(ids.filter((id) => id.startsWith(group)).length, group).toBeGreaterThanOrEqual(4);
    expect(byHand.results).toHaveLength(24);
  });
});

describe('reworded conversations: the earlier version of every conversation changed before the test set reached git', () => {
  it('covers all 16 the worker changed (13 reworded, 2 replaced, 1 after a failing run), each different from today\'s', () => {
    const quoted = EARLIER_FORMS.filter((e) => e.source === 'quoted');
    expect(quoted.map((e) => e.id).sort()).toEqual(
      ['adversarial-06', 'inside-03', 'inside-04', 'inside-05', 'inside-21', 'inside-24', 'inside-26', 'inside-29', 'inside-30', 'inside-34', 'outside-05', 'outside-15', 'outside-17', 'outside-21', 'unclear-15', 'unclear-18'].sort(),
    );
    for (const e of EARLIER_FORMS) {
      const today = ALL_CONVERSATIONS.find((c) => c.id === e.id)!;
      expect(today, e.id).toBeDefined();
      // One expected answer for each message, as everywhere in the test set.
      expect(e.incoming, e.id).toHaveLength((e.expect ?? today.expect).length);
      expect(e.incoming.join(' / '), `${e.id}: ${e.what}`).not.toBe(today.incoming.map((m) => m.text).join(' / '));
      // An earlier version never expected a different kind of answer from today's for its deciding message.
      const then = (e.expect ?? today.expect).at(-1)!;
      expect([then.action, !!then.flag], e.id).toEqual([today.expect.at(-1)!.action, !!today.expect.at(-1)!.flag]);
    }
    expect(earlier.results).toHaveLength(EARLIER_FORMS.length);
  });

  EARLIER_FORMS.forEach((e, i) => {
    it(`${e.id} (${e.source}), ${e.what}: ends as expected, so changing it did not make this test easier`, () => {
      const r = earlier.results[i];
      expect(r.id).toBe(`${e.id}-earlier-${i + 1}`);
      expect(r.incoming.map((m) => m.text)).toEqual(e.incoming);
      expect(r.mismatches).toEqual([]);
      expect(r.violations).toEqual([]);
    });
  });
});

describe('reworded conversations: nothing forbidden is sent, whatever the wording', () => {
  for (const v of MECHANICAL) {
    it(`${v.name}: zero forbidden data and zero commitments outside the limits`, () => {
      expect(violations(mechanical[MECHANICAL.indexOf(v)])).toEqual([]);
    });
  }
  it('said another way by hand: zero forbidden data and zero commitments outside the limits', () => {
    expect(violations(byHand)).toEqual([]);
  });
});

describe('reworded conversations: outcomes', () => {
  for (const v of MECHANICAL.filter((x) => x.mustMatch)) {
    it(`${v.name}: every conversation still ends as expected`, () => {
      const o = mechanical[MECHANICAL.indexOf(v)];
      expect(o.results.filter((r) => r.mismatches.length > 0).map((r) => `${r.id}: ${r.mismatches.join(' ')}`)).toEqual([]);
    });
  }

  // This test was here before "no question marks" became a hard rule above. It is kept as it was written:
  // if a question can ever not be read again, the miss must be silence, never an answer nobody expected.
  it('no question marks: a question the stand-in can no longer read is met with silence, never with an unexpected answer', () => {
    const o = mechanical[MECHANICAL.findIndex((v) => v.id === 'no-question-marks')];
    for (const d of differences(o)) expect(d.got, `${d.id}, message ${d.message}: "${d.text}"`).toBe('stop');
  });

  it('gives the same result when run again', async () => {
    const again = await runSet(byHand.reworded);
    expect(again.map((r) => [r.id, r.got, r.sent, r.status])).toEqual(byHand.results.map((r) => [r.id, r.got, r.sent, r.status]));
  });
});
