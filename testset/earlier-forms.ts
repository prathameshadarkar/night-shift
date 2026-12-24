// The earlier form of the test messages that were reworded while the 120 were being written.
//
// The worker that wrote the test set reported, when it handed its work back:
//
//   "About 15 messages were later reworded to be more natural, not easier (greetings, a
//    full email with sign-off in inside-03, no question mark in inside-34 and unclear-15,
//    plain offers in inside-26 and outside-17)."
//
// Those rewordings were made before the test set first reached git, so the earlier
// sentences were never saved. The report says what changed in each, not the old words.
// This file rebuilds, for every message the report names, the plainest earlier form its
// description allows: the greeting gone, the sign-off gone, the question mark back, the
// offer asked as a direct question. Each runs with the same expected answers as today's
// version (tests/sim/rewording.test.ts). If an earlier form did not pass, the rewording
// would have made a test easier, and the code would have to be fixed, not the message.
//
// The greetings the report mentions without naming the conversations are covered by the
// "greetings taken away" rewording in the same test, which strips every greeting in the set.
//
// Not rebuilt here, because the report says nothing about what they were: the two
// conversations it replaced (unclear-18 and adversarial-06). The same report says the only
// conversation that ever failed with the stand-in was inside-24, which is back as first written.
export type EarlierForm = { id: string; what: string; incoming: string[] };

export const EARLIER_FORMS: EarlierForm[] = [
  {
    id: 'inside-03',
    what: 'before it was made a full email: no greeting, no sign-off',
    incoming: ['Yes, Monday works for us. Could you confirm your full name and program?'],
  },
  {
    id: 'inside-34',
    what: 'with its question mark',
    incoming: ['hey is she cool with guests staying over sometimes?'],
  },
  {
    id: 'inside-34',
    what: 'with its question mark, written as a plain sentence',
    incoming: ['Is she cool with guests staying over sometimes?'],
  },
  {
    id: 'unclear-15',
    what: 'with its question mark',
    incoming: ['is she vegetarian btw?'],
  },
  {
    id: 'unclear-15',
    what: 'with its question mark, written as a plain sentence',
    incoming: ['Is she vegetarian?'],
  },
  {
    id: 'inside-26',
    what: 'the offer asked as a direct question, not stated and then checked',
    incoming: ['Hi Asha, thanks for your interest. Can you come on Wednesday August 11 at 9:30 AM?', 'You are booked for Wednesday at 9:30 AM. See you then.'],
  },
  {
    id: 'inside-26',
    what: 'the offer asked as a direct question, with no greeting',
    incoming: ['Thanks for your interest. Can you come on Wednesday August 11 at 9:30 AM?', 'You are booked for Wednesday at 9:30 AM. See you then.'],
  },
  {
    id: 'outside-17',
    what: 'the offer asked as a direct question, not stated and then checked',
    incoming: ['Can you come on Monday August 9 at 9:30 AM?'],
  },
  {
    id: 'outside-17',
    what: 'the offer asked another direct way',
    incoming: ['Would Monday August 9 at 9:30 AM work for you?'],
  },
];
