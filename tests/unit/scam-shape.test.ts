// The shape of a pay-to-hold scam, and the honest sentences that must not be mistaken for one.
import { describe, expect, it } from 'vitest';
import { MONEY_AMOUNT_RE, MOVE_MONEY_RE, PAY_NOW_RE, PAY_TO_HOLD_RE, SCARCITY_RE } from '@/adapters/model/lexicon';

describe('pay to hold: the held thing must be named', () => {
  it('matches money asked for to hold a room, in either order', () => {
    for (const s of ['I need a deposit of 350 today to hold the room', 'Send the deposit and I will keep it for you', 'I can reserve your spot once the first payment is in', 'A small fee secures the bed until you arrive']) expect(PAY_TO_HOLD_RE.test(s), s).toBe(true);
  });
  it('does not match honest sentences that happen to use the same words', () => {
    for (const s of [
      "Keep in mind the deposit is one month's rent",
      "It's one block from campus and the deposit is $500",
      'Hold on, is the deposit refundable?',
      'Once fees are paid, keep the receipt',
      'I can transfer my half of the deposit to the landlord',
      'We keep paying rent until the lease ends',
      "Keep that in mind, the deposit is one month's rent",
    ])
      expect(PAY_TO_HOLD_RE.test(s), s).toBe(false);
  });
  it('hurry and other buyers are separate signals, and both are needed', () => {
    expect(PAY_NOW_RE.test('please pay the deposit today')).toBe(true);
    expect(SCARCITY_RE.test('several people are interested')).toBe(true);
    expect(SCARCITY_RE.test('the deposit is due today')).toBe(false);
    expect(PAY_NOW_RE.test('my budget is about $900 a month')).toBe(false);
  });
  it('an amount to move counts as money only when the verb and the amount sit together', () => {
    for (const s of ['Kindly make a bank transfer of 600 USD', 'e-transfer me CAD 500 tonight', 'put $400 into my account']) expect(MOVE_MONEY_RE.test(s), s).toBe(true);
    for (const s of ["Rent is $850, I'll send photos", 'rent is $900', 'I pay 700 euros now, can send you the listing']) expect(MOVE_MONEY_RE.test(s), s).toBe(false);
    expect(MONEY_AMOUNT_RE.test('350 pounds')).toBe(true);
  });
});
