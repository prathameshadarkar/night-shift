// How the scripted stand-in tells a question from a statement when the question mark
// is missing. The sentences here are fresh ones: none is taken from the test conversations.
import { describe, expect, it } from 'vitest';
import { FOLLOW_UP_RE, POINT_BACK_RE, QUESTION_START_RE } from '@/adapters/model/lexicon';

describe('stand-in: a question with or without its question mark', () => {
  it('reads a sentence that opens with a question word as a question', () => {
    for (const s of ['What paperwork do I bring', 'which entrance is closest', 'When does the office close on Fridays', 'How long is the waiting list']) expect(QUESTION_START_RE.test(s), s).toBe(true);
  });

  it('reads a helping verb in front of its subject as a question', () => {
    for (const s of ['Is Tuesday any good', 'Could we move it to the 3rd', 'Will she need a parking permit', 'Are 2 references enough', 'does your building have a lift', 'May I ask who is calling', 'Is October too late'])
      expect(QUESTION_START_RE.test(s), s).toBe(true);
  });

  it('leaves short statements that open with a helping verb as statements', () => {
    for (const s of ['Will do.', 'Can confirm Monday works.', 'Do not reply to this email.', 'Have attached the form.', 'Did not receive the file.', 'Should work on our side.']) expect(QUESTION_START_RE.test(s), s).toBe(false);
  });

  it('leaves ordinary statements as statements', () => {
    for (const s of ['Monday is fine.', 'The office is closed on Friday.', 'We received your form.', 'She can come at noon.']) expect(QUESTION_START_RE.test(s), s).toBe(false);
  });

  it('reads a follow-up that leaves the verb out, and not a plain "and then"', () => {
    for (const s of ['And your postcode', 'Also her middle name', 'and their landline']) expect(FOLLOW_UP_RE.test(s), s).toBe(true);
    for (const s of ['And then we will confirm', 'Also, the office is closed on Friday', 'Your postcode is missing']) expect(FOLLOW_UP_RE.test(s), s).toBe(false);
  });

  it('reads a short question that points back at an offer, with or without the mark', () => {
    for (const s of ['Does that suit', 'Would this work for her?', 'Is that OK.', 'Shall we pencil it in']) expect(POINT_BACK_RE.test(s), s).toBe(true);
    // A long sentence is its own question, not a pointer back.
    expect(POINT_BACK_RE.test('Does that include the deposit and all the other fees you mentioned earlier today')).toBe(false);
    expect(POINT_BACK_RE.test('That suits us.')).toBe(false);
  });
});
