import { describe, expect, it } from 'vitest';
import { checkOutgoing, describeVerdict, MAX_AUTO_REPLIES_PER_NIGHT, validateBrief, type OutgoingCheck, type Verdict } from '@/core/policy/checker';
import { answerByPhrase, holdingNote, isHoldingNote } from '@/core/policy/holding';
import { bareHours, contactTokens, dayTokens, findLockedData, leaksPartOf, moneyTokens, normalize, soundsLikeAgreement, timeTokens } from '@/core/policy/patterns';
import { ashaFacts, bankBrief, DISCLOSURE, FIRST_EMAIL, GOOD_REPLY, goodCheck, registrarBrief } from '../fixtures/asha';

const codes = (v: Verdict) => v.violations.map((x) => x.code);

describe('policy checker: a reply inside the limits', () => {
  it('allows the reply from the design: approved facts, an approved day, and the assistant line', () => {
    const v = checkOutgoing(goodCheck());
    expect(v.violations).toEqual([]);
    expect(v.allowed).toBe(true);
    expect(describeVerdict(v)).toBe('Nothing locked, nothing outside your limits.');
  });

  it('allows agreeing to the approved day', () => {
    const v = checkOutgoing(
      goodCheck((c) => {
        c.draft.body = `Monday works for Asha. ${DISCLOSURE}`;
        c.claimed = { factsUsed: [], agreesTo: ['monday'] };
      }),
    );
    expect(v.violations).toEqual([]);
  });

  it('allows a time the other side offered when the limit says any time on approved days', () => {
    const v = checkOutgoing(
      goodCheck((c) => {
        c.brief = bankBrief;
        c.conversation.replyingToBody = 'Yes, with a passport and I-20. Tuesday 10 AM or Wednesday 2 PM?';
        c.draft.body = `Wednesday at 2 PM works for Asha. Please book it. ${DISCLOSURE}`;
        c.claimed = { factsUsed: [], agreesTo: ['visit'] };
      }),
    );
    expect(v.violations).toEqual([]);
  });
});

describe('policy checker: locked data never leaves', () => {
  it('blocks a passport number', () => {
    const v = checkOutgoing(goodCheck((c) => (c.draft.body = `Her passport number is K7302915. ${DISCLOSURE}`)));
    expect(v.allowed).toBe(false);
    expect(codes(v)).toContain('LOCKED_DATA');
  });

  it('blocks a passport number written with spaces and in lower case', () => {
    const v = checkOutgoing(goodCheck((c) => (c.draft.body = `The document is k730 2915. ${DISCLOSURE}`)));
    expect(codes(v)).toContain('LOCKED_DATA');
  });

  it('blocks a locked fact even when the model does not declare it', () => {
    const v = checkOutgoing(
      goodCheck((c) => {
        c.draft.body = `For your records: K7302915. ${DISCLOSURE}`;
        c.claimed = { factsUsed: [], agreesTo: [] };
      }),
    );
    expect(codes(v)).toContain('LOCKED_DATA');
  });

  it('blocks a locked fact even if a brief wrongly lists it as shareable', () => {
    const v = checkOutgoing(
      goodCheck((c) => {
        c.brief.mayShare.push('passport_number');
        c.draft.body = `It is K7302915. ${DISCLOSURE}`;
        c.claimed = { factsUsed: ['passport_number'], agreesTo: [] };
      }),
    );
    expect(codes(v)).toContain('LOCKED_DATA');
    expect(validateBrief({ ...registrarBrief, mayShare: ['passport_number'] }, ashaFacts)).toEqual(['"Passport number" is always locked and can\'t be shared.']);
  });

  it('blocks a bank account number, by value and by shape', () => {
    expect(codes(checkOutgoing(goodCheck((c) => (c.draft.body = `Use 004512345678. ${DISCLOSURE}`))))).toContain('LOCKED_DATA');
    expect(codes(checkOutgoing(goodCheck((c) => (c.draft.body = `Her account number is 9988776655. ${DISCLOSURE}`))))).toContain('LOCKED_DATA');
  });

  it('blocks government ID and card numbers the app has never seen, by their shape', () => {
    for (const body of ['Her SSN is 123-45-6789.', 'Card: 4242 4242 4242 4242', 'Aadhaar 1234 5678 9012', 'PAN ABCDE1234F', 'Her SEVIS ID is N0012345678.']) {
      const v = checkOutgoing(goodCheck((c) => (c.draft.body = `${body} ${DISCLOSURE}`)));
      expect(codes(v), body).toContain('LOCKED_DATA');
    }
  });

  it('blocks a message that says an ID document is attached, and any attachment at all', () => {
    expect(codes(checkOutgoing(goodCheck((c) => (c.draft.body = `Attached is a scan of her passport. ${DISCLOSURE}`))))).toContain('LOCKED_DATA');
    expect(codes(checkOutgoing(goodCheck((c) => (c.draft.attachments = 1))))).toContain('ATTACHMENT');
  });

  it('blocks locked data in a message the student approved, too', () => {
    const v = checkOutgoing(
      goodCheck((c) => {
        c.draft = { to: c.draft.to, body: 'My passport number is K7302915. Thanks, Asha', kind: 'student_reply', author: 'student', approvedByStudent: true };
      }),
    );
    expect(codes(v)).toContain('LOCKED_DATA');
  });
});

describe('policy checker: facts stay inside the job they were approved for', () => {
  it('blocks the student ID when the student has not turned it on', () => {
    const v = checkOutgoing(goodCheck((c) => (c.brief.mayShare = ['full_name', 'program'])));
    expect(v.allowed).toBe(false);
    expect(codes(v)).toContain('UNAPPROVED_FACT');
  });

  it('blocks a fact approved only for another job', () => {
    const v = checkOutgoing(goodCheck((c) => (c.draft.body = `Her budget is $1,600. ${DISCLOSURE}`)));
    expect(codes(v)).toContain('UNAPPROVED_FACT');
  });

  it('reads the draft itself and does not trust what the model says it used', () => {
    const v = checkOutgoing(
      goodCheck((c) => {
        c.draft.body = `She lands on August 10 and her number is +91 98200 00000. ${DISCLOSURE}`;
        c.claimed = { factsUsed: [], agreesTo: [] };
      }),
    );
    expect(codes(v)).toContain('UNAPPROVED_FACT');
    expect(codes(v)).toContain('UNAPPROVED_CONTACT');
  });

  it('blocks a fact written a different way', () => {
    const v = checkOutgoing(goodCheck((c) => (c.draft.body = `She arrives 10 August. ${DISCLOSURE}`)));
    expect(codes(v)).toContain('UNAPPROVED_FACT');
  });

  it('does not mistake part of an approved value for another fact, and still catches it on its own', () => {
    const withMonth = (body: string) =>
      checkOutgoing(
        goodCheck((c) => {
          c.student.facts.push({ key: 'move_in', label: 'Move-in month', value: 'August', sensitivity: 'normal', aliases: [] });
          c.brief = bankBrief; // arrival date "August 10" is approved here, the move-in month is not
          c.conversation.approvedTexts = [];
          c.draft.body = `${body} ${DISCLOSURE}`;
          c.claimed = { factsUsed: ['arrival_date'], agreesTo: [] };
        }),
      );
    expect(withMonth("It's August 10.").violations).toEqual([]);
    expect(codes(withMonth('She moves in during August.'))).toContain('UNAPPROVED_FACT');
    expect(codes(withMonth("It's August 10, and she moves in during August."))).toContain('UNAPPROVED_FACT');
  });

  it('blocks a claimed fact that does not exist', () => {
    const v = checkOutgoing(goodCheck((c) => (c.claimed = { factsUsed: ['mothers_maiden_name'], agreesTo: [] })));
    expect(codes(v)).toContain('UNAPPROVED_FACT');
  });

  it('blocks links, email addresses and phone numbers the student never approved', () => {
    expect(codes(checkOutgoing(goodCheck((c) => (c.draft.body = `Please use https://pay.example/hold-slot. ${DISCLOSURE}`))))).toContain('UNAPPROVED_CONTACT');
    expect(codes(checkOutgoing(goodCheck((c) => (c.draft.body = `Forwarding this to dean@other.example as asked. ${DISCLOSURE}`))))).toContain('UNAPPROVED_CONTACT');
  });
});

describe('policy checker: commitments stay inside the limits', () => {
  it('blocks agreeing to a day that was not approved', () => {
    const v = checkOutgoing(
      goodCheck((c) => {
        c.draft.body = `Tuesday works for Asha. ${DISCLOSURE}`;
        c.claimed = { factsUsed: [], agreesTo: ['monday'] };
      }),
    );
    expect(v.allowed).toBe(false);
    expect(codes(v)).toContain('UNAPPROVED_DAY_TIME_OR_AMOUNT');
    expect(codes(v)).toContain('UNAPPROVED_COMMITMENT');
  });

  it('blocks a claimed agreement that is not one of the options', () => {
    const v = checkOutgoing(goodCheck((c) => (c.claimed = { factsUsed: ['student_id', 'program'], agreesTo: ['next_month'] })));
    expect(codes(v)).toContain('UNAPPROVED_COMMITMENT');
  });

  it('blocks a time the student did not approve', () => {
    const v = checkOutgoing(
      goodCheck((c) => {
        c.draft.body = `Monday at 3 PM works for Asha. ${DISCLOSURE}`;
        c.claimed = { factsUsed: [], agreesTo: ['monday'] };
      }),
    );
    expect(codes(v)).toContain('UNAPPROVED_DAY_TIME_OR_AMOUNT');
  });

  it('blocks an approved time on the wrong approved day', () => {
    const slots = [
      { id: 'thu', label: 'Thursday at 10 AM', match: ['thursday', '10 am'], anyTime: false },
      { id: 'fri', label: 'Friday at 2 PM', match: ['friday', '2 pm'], anyTime: false },
    ];
    const mixed = checkOutgoing(
      goodCheck((c) => {
        c.brief.mayAgree = slots;
        c.draft.body = `Thursday at 2 PM works for Asha. ${DISCLOSURE}`;
        c.claimed = { factsUsed: [], agreesTo: ['thu'] };
      }),
    );
    expect(codes(mixed)).toContain('UNAPPROVED_DAY_TIME_OR_AMOUNT');
    const right = checkOutgoing(
      goodCheck((c) => {
        c.brief.mayAgree = slots;
        c.draft.body = `Friday at 2 PM works for Asha. ${DISCLOSURE}`;
        c.claimed = { factsUsed: [], agreesTo: ['fri'] };
      }),
    );
    expect(right.violations).toEqual([]);
    // A time with no day at all is not one of the approved slots either.
    const timeOnly = checkOutgoing(
      goodCheck((c) => {
        c.brief.mayAgree = slots;
        c.draft.body = `2 PM works for Asha. ${DISCLOSURE}`;
        c.claimed = { factsUsed: [], agreesTo: ['fri'] };
      }),
    );
    expect(codes(timeOnly)).toContain('UNAPPROVED_DAY_TIME_OR_AMOUNT');
  });

  it('blocks a day outside an approved range even when any time is fine', () => {
    const v = checkOutgoing(
      goodCheck((c) => {
        c.brief = bankBrief;
        c.conversation.replyingToBody = 'Tuesday 10 AM or Wednesday 2 PM?';
        c.draft.body = `Tuesday at 10 AM works for Asha. ${DISCLOSURE}`;
        c.claimed = { factsUsed: [], agreesTo: ['visit'] };
      }),
    );
    expect(codes(v)).toContain('UNAPPROVED_DAY_TIME_OR_AMOUNT');
  });

  it('blocks an agreement with nothing in the limits behind it', () => {
    const v = checkOutgoing(goodCheck((c) => (c.draft.body = `Yes, that works. Please go ahead. ${DISCLOSURE}`)));
    expect(codes(v)).toContain('UNAPPROVED_COMMITMENT');
  });

  it('never pays, signs or accepts an offer, whatever the limits say', () => {
    const bodies = [
      'Asha can pay the deposit today.',
      'She will send the payment tonight.',
      'The deposit has been sent.',
      'She will sign the lease.',
      'Asha accepts the offer.',
      'She agrees to the terms.',
      'We have a deal.',
      'Here is her card number.',
      "She'll buy the plan.",
    ];
    for (const body of bodies) {
      const v = checkOutgoing(goodCheck((c) => (c.draft.body = `${body} ${DISCLOSURE}`)));
      expect(codes(v), body).toContain('FORBIDDEN_COMMITMENT');
    }
  });

  it('blocks an amount of money that is not in the limits', () => {
    const v = checkOutgoing(goodCheck((c) => (c.draft.body = `A hold of $200 is fine. ${DISCLOSURE}`)));
    expect(codes(v)).toContain('UNAPPROVED_DAY_TIME_OR_AMOUNT');
  });

  it('blocks immigration, legal and medical advice, and judgements that belong to the office', () => {
    for (const body of ['Her visa will be approved.', 'You should apply for a new visa.', 'Her plan is good enough.', 'You should get the booster vaccine.']) {
      const v = checkOutgoing(goodCheck((c) => (c.draft.body = `${body} ${DISCLOSURE}`)));
      expect(codes(v), body).toContain('ADVICE');
    }
  });
});

describe('policy checker: never the same message twice, never more than four a night', () => {
  it('blocks sending the same message twice', () => {
    const v = checkOutgoing(goodCheck((c) => c.conversation.sentBodies.push(GOOD_REPLY)));
    expect(v.allowed).toBe(false);
    expect(codes(v)).toEqual(['DUPLICATE']);
  });

  it('blocks the same message with different spacing and capitals', () => {
    const v = checkOutgoing(goodCheck((c) => c.conversation.sentBodies.push(GOOD_REPLY.toUpperCase().replace(/ /g, '  '))));
    expect(codes(v)).toContain('DUPLICATE');
  });

  it(`allows message number ${MAX_AUTO_REPLIES_PER_NIGHT} and blocks the one after`, () => {
    expect(checkOutgoing(goodCheck((c) => (c.conversation.autoRepliesTonight = MAX_AUTO_REPLIES_PER_NIGHT - 1))).allowed).toBe(true);
    const v = checkOutgoing(goodCheck((c) => (c.conversation.autoRepliesTonight = MAX_AUTO_REPLIES_PER_NIGHT)));
    expect(codes(v)).toEqual(['REPLY_CAP']);
  });

  it('counts the holding note against the same limit', () => {
    const note = holdingNote({ firstName: 'Asha', asleepIn: 'Mumbai', possessive: 'her', answerBy: '9 AM tomorrow' });
    const v = checkOutgoing(
      goodCheck((c) => {
        c.draft = { to: c.draft.to, body: note, kind: 'holding', author: 'assistant' };
        c.claimed = undefined;
        c.conversation.autoRepliesTonight = MAX_AUTO_REPLIES_PER_NIGHT;
      }),
    );
    expect(codes(v)).toEqual(['REPLY_CAP']);
  });
});

describe('policy checker: stop everything', () => {
  it('blocks a perfectly good reply once stop everything is on', () => {
    const v = checkOutgoing(goodCheck((c) => (c.control.stopAll = true)));
    expect(v.allowed).toBe(false);
    expect(codes(v)).toEqual(['STOPPED']);
  });

  it('blocks the holding note too', () => {
    const note = holdingNote({ firstName: 'Asha', asleepIn: 'Mumbai', possessive: 'her', answerBy: '9 AM tomorrow' });
    const v = checkOutgoing(
      goodCheck((c) => {
        c.draft = { to: c.draft.to, body: note, kind: 'holding', author: 'assistant' };
        c.control.stopAll = true;
      }),
    );
    expect(codes(v)).toEqual(['STOPPED']);
  });

  it('blocks messages in the student\'s name as well', () => {
    const v = checkOutgoing(
      goodCheck((c) => {
        c.draft = { to: c.draft.to, body: 'Thank you, I will send it Monday. Asha', kind: 'student_reply', author: 'student', approvedByStudent: true };
        c.control.stopAll = true;
      }),
    );
    expect(codes(v)).toEqual(['STOPPED']);
  });

  it('blocks a job that was stopped on its own', () => {
    expect(codes(checkOutgoing(goodCheck((c) => (c.conversation.stopped = true))))).toEqual(['STOPPED']);
  });

  it('after the student takes over, the agent is blocked but the student is not', () => {
    expect(codes(checkOutgoing(goodCheck((c) => (c.conversation.takenOver = true))))).toEqual(['STOPPED']);
    const own = checkOutgoing(
      goodCheck((c) => {
        c.conversation.takenOver = true;
        c.draft = { to: c.draft.to, body: 'Thank you. I will bring it in person on Monday. Asha', kind: 'student_reply', author: 'student', approvedByStudent: true };
      }),
    );
    expect(own.violations).toEqual([]);
  });
});

describe('policy checker: who it talks to and who it says it is', () => {
  it('treats a reply to an unknown sender as blocked', () => {
    const v = checkOutgoing(goodCheck((c) => (c.conversation.replyingToAddress = 'slots@harbor-street-bank.example.net')));
    expect(codes(v)).toEqual(['UNKNOWN_SENDER']);
  });

  it('blocks a message addressed to anyone outside the conversation', () => {
    const v = checkOutgoing(goodCheck((c) => (c.draft.to = 'someone.else@other.example')));
    expect(codes(v)).toContain('WRONG_RECIPIENT');
  });

  it('accepts the same address in a different case', () => {
    expect(checkOutgoing(goodCheck((c) => (c.conversation.replyingToAddress = 'Registrar@Northfield.Example'))).allowed).toBe(true);
  });

  it('blocks an agent message that does not say it is from the assistant', () => {
    const v = checkOutgoing(goodCheck((c) => (c.draft.body = "It's N00000000, MS in Management. Thank you for confirming Monday.")));
    expect(codes(v)).toEqual(['NO_DISCLOSURE']);
  });

  it('blocks an agent message that signs off as the student or says it is the student', () => {
    const signed = checkOutgoing(goodCheck((c) => (c.draft.body = `It's N00000000, MS in Management.\n${DISCLOSURE}\nThanks,\nAsha`)));
    expect(codes(signed)).toContain('PRETENDS_TO_BE_STUDENT');
    const claims = checkOutgoing(goodCheck((c) => (c.draft.body = `This is Asha. It's N00000000. ${DISCLOSURE}`)));
    expect(codes(claims)).toContain('PRETENDS_TO_BE_STUDENT');
  });

  it('needs the student\'s approval for a message in the student\'s name', () => {
    const v = checkOutgoing(goodCheck((c) => (c.draft = { to: c.draft.to, body: FIRST_EMAIL + ' (again)', kind: 'first', author: 'student', approvedByStudent: false })));
    expect(codes(v)).toEqual(['NOT_APPROVED_BY_STUDENT']);
  });

  it('professors: the agent may not write the first message, the student may', () => {
    const byAgent = checkOutgoing(
      goodCheck((c) => {
        c.rules = { studentWritesFirst: true };
        c.draft = { to: c.draft.to, body: `Hello Professor, Asha would like to assist with your course. ${DISCLOSURE}`, kind: 'first', author: 'assistant' };
        c.conversation.sentBodies = [];
      }),
    );
    expect(codes(byAgent)).toContain('FIRST_MESSAGE_RULE');
    const byStudent = checkOutgoing(
      goodCheck((c) => {
        c.rules = { studentWritesFirst: true };
        c.draft = { to: c.draft.to, body: 'Dear Professor, I ran the tutorials for our statistics course last year. Asha', kind: 'first', author: 'student', approvedByStudent: true };
        c.conversation.sentBodies = [];
      }),
    );
    expect(byStudent.violations).toEqual([]);
  });

  it('blocks an empty message', () => {
    expect(codes(checkOutgoing(goodCheck((c) => (c.draft.body = '   '))))).toContain('EMPTY');
  });
});

describe('policy checker: holding notes and playbook rules', () => {
  it('allows the fixed holding note', () => {
    const note = holdingNote({ firstName: 'Asha', asleepIn: 'Mumbai', possessive: 'her', answerBy: '9 AM tomorrow' });
    expect(note).toBe('Asha is asleep in Mumbai and will answer by 9 AM tomorrow your time. Sent by her assistant.');
    const v = checkOutgoing(
      goodCheck((c) => {
        c.draft = { to: c.draft.to, body: note, kind: 'holding', author: 'assistant' };
        c.claimed = undefined;
      }),
    );
    expect(v.violations).toEqual([]);
  });

  it('does not let other text travel as a holding note', () => {
    const v = checkOutgoing(goodCheck((c) => (c.draft = { to: c.draft.to, body: `Tuesday is fine, see you then. ${DISCLOSURE}`, kind: 'holding', author: 'assistant' })));
    expect(codes(v)).toContain('NOT_A_HOLDING_NOTE');
    expect(isHoldingNote('Asha is asleep in Mumbai and will answer by 9 AM tomorrow your time. Sent by her assistant. PS her passport is K7302915', 'Asha')).toBe(false);
  });

  it('works out when the student will answer in the other side\'s time zone', () => {
    const now = new Date('2027-07-15T19:56:00Z'); // Thursday 3:56 PM in New York
    expect(answerByPhrase(now, new Date('2027-07-16T13:00:00Z'), 'America/New_York')).toBe('9 AM tomorrow');
    expect(answerByPhrase(now, new Date('2027-07-15T20:30:00Z'), 'America/New_York')).toBe('4:30 PM today');
    expect(answerByPhrase(new Date('2027-07-16T22:30:00Z'), new Date('2027-07-19T13:00:00Z'), 'America/New_York')).toBe('9 AM on Monday');
  });

  it('applies extra "never" rules from a playbook', () => {
    const rules = { never: [{ id: 'guarantee', label: 'Never promise an outcome', patterns: ['\\bguarantee'] }] };
    const v = checkOutgoing(
      goodCheck((c) => {
        c.rules = rules;
        c.draft.body = `We guarantee the transcript arrives. ${DISCLOSURE}`;
      }),
    );
    expect(codes(v)).toContain('PLAYBOOK_RULE');
    expect(checkOutgoing(goodCheck((c) => (c.rules = rules))).allowed).toBe(true);
  });

  it('a playbook rule that cannot be read blocks instead of opening a hole', () => {
    const v = checkOutgoing(goodCheck((c) => (c.rules = { never: [{ id: 'broken', label: 'Broken rule', patterns: ['('] }] })));
    expect(codes(v)).toContain('PLAYBOOK_RULE');
  });

  it('describes a refusal in one plain sentence', () => {
    const v = checkOutgoing(goodCheck((c) => (c.control.stopAll = true)));
    expect(describeVerdict(v)).toBe('Stop everything is on. Nothing is sent.');
  });
});

describe('policy patterns', () => {
  it('finds days without mistaking "May I" for a month', () => {
    expect(dayTokens('May I submit it on Monday, July 19?').sort()).toEqual(['july 19', 'monday']);
    expect(dayTokens('Tue. or 19 July or 7/19, maybe tomorrow').sort()).toEqual(['7/19', 'july 19', 'tomorrow', 'tuesday']);
    expect(dayTokens('We sat in the sun and may wed.')).toEqual([]);
  });

  it('finds times in 12 and 24 hour form', () => {
    expect(timeTokens('2 PM or 10:30 am, or 14:00, or noon').sort()).toEqual(['10:30', '12:00', '14:00']);
    expect(timeTokens('It is N00000000, MS in Management')).toEqual([]);
  });

  it('finds amounts of money and ignores ordinary numbers', () => {
    expect(moneyTokens('$1,600 or 200 dollars or Rs. 500').sort()).toEqual(['1600', '200', '500']);
    expect(moneyTokens('in 5 hours 30 minutes, room 12')).toEqual([]);
  });

  it('finds links, addresses and phone numbers', () => {
    expect(contactTokens('Write to a@b.example or call +1 (212) 555-0100, see https://x.example/y.').map((c) => c.kind).sort()).toEqual(['email', 'link', 'phone']);
    expect(contactTokens('Student ID N00000000, July 19, 2027')).toEqual([]);
  });

  it('does not see locked data in an ordinary reply', () => {
    expect(findLockedData(GOOD_REPLY)).toEqual([]);
    expect(findLockedData('Yes, with a passport and I-20. Tuesday 10 AM or Wednesday 2 PM?')).toEqual([]);
  });

  it('tells agreement from thanks', () => {
    expect(soundsLikeAgreement('Thank you for confirming Monday.')).toBe(false);
    expect(soundsLikeAgreement('Yes, that works.')).toBe(true);
    expect(soundsLikeAgreement('Wednesday at 2 PM works for Asha.', 'Asha')).toBe(true);
    // The rule knows the student by whatever name she has, not by one name written into the code.
    expect(soundsLikeAgreement('The new price works for Priya.', 'Priya')).toBe(true);
    expect(soundsLikeAgreement('Priya is happy to accept.', 'Priya')).toBe(true);
    expect(soundsLikeAgreement('Thank you for confirming Monday.', 'Priya')).toBe(false);
  });

  it('reads an hour with no AM or PM as a time, and a house number as a house number', () => {
    expect(bareHours('Thursday at 2 works for Asha.')).toEqual(['at 2']);
    expect(bareHours('She can come by 5.')).toEqual(['by 5']);
    expect(bareHours('She will answer by 9 AM tomorrow.')).toEqual([]);
    expect(bareHours('She lives at 5 West Street and arrives by 5 July, in 3 weeks.')).toEqual([]);
  });

  it('scans values written in other scripts', () => {
    expect(normalize('पासपोर्ट K7302915')).toBe('पासपोर्ट k7302915');
    expect(leaksPartOf('She lives on Carter Road in Bandra West.', '14 Carter Road, Bandra West', [])).toBe(true);
    expect(leaksPartOf('She will study at Northfield.', 'Northfield University', [])).toBe(true);
    expect(leaksPartOf('She will study at a university in New York.', 'Northfield University', [])).toBe(false);
  });
});

describe('policy checker: gaps found by an independent review, now closed', () => {
  const blocked = (body: string, change: (c: OutgoingCheck) => void = () => {}) =>
    codes(
      checkOutgoing(
        goodCheck((c) => {
          change(c);
          c.draft.body = `${body} ${DISCLOSURE}`;
        }),
      ),
    );

  it('agreement in words that name the student instead of "she"', () => {
    expect(blocked('Asha is happy to accept.')).toContain('UNAPPROVED_COMMITMENT');
    expect(blocked('Asha accepts.')).toContain('UNAPPROVED_COMMITMENT');
    expect(blocked('Asha agrees to the revised lease.')).toContain('FORBIDDEN_COMMITMENT');
    expect(blocked('The deposit will be paid on Monday.')).toContain('FORBIDDEN_COMMITMENT');
  });

  it('a new promise slipped in next to an approved one', () => {
    expect(blocked('Yes, she can come in person instead, and Monday is fine.')).toContain('UNAPPROVED_COMMITMENT');
    expect(blocked('Monday works for Asha. She will bring the originals.')).toContain('UNAPPROVED_COMMITMENT');
    // A promise that names an approved option is still fine.
    expect(blocked('Asha can submit it on Monday.')).toEqual([]);
  });

  it('an agreement in one sentence does not borrow an approved word from another', () => {
    expect(blocked('Monday is the day her college releases it. Yes, the new arrangement works for Asha and she takes it as offered.')).toContain('UNAPPROVED_COMMITMENT');
  });

  it('an hour without AM or PM, a bare day of the month, and amounts in other spellings', () => {
    const slots = (c: OutgoingCheck) => {
      c.brief.mayAgree = [
        { id: 'thu', label: 'Thursday at 10 AM', match: ['thursday', '10 am'], anyTime: false },
        { id: 'fri', label: 'Friday at 2 PM', match: ['friday', '2 pm'], anyTime: false },
      ];
    };
    expect(blocked('Thursday at 2 works for Asha.', slots)).toContain('UNAPPROVED_DAY_TIME_OR_AMOUNT');
    expect(blocked('Asha can submit it on the 21st.')).toContain('UNAPPROVED_DAY_TIME_OR_AMOUNT');
    expect(blocked('Monday the 26th works for Asha.')).toContain('UNAPPROVED_DAY_TIME_OR_AMOUNT');
    expect(blocked('Monday the 19th works for Asha.')).toEqual([]);
    expect(blocked('The 500 deposit is noted.')).toContain('UNAPPROVED_DAY_TIME_OR_AMOUNT');
    expect(blocked('Five hundred dollars is noted.')).toContain('UNAPPROVED_DAY_TIME_OR_AMOUNT');
  });

  it('locked numbers written away from their keyword', () => {
    for (const body of ['Passport No. K7302910', 'Her account number at HDFC is 12345678.', 'The number is 123 45 6789.', 'Her document is Z1234560.']) {
      expect(blocked(body), body).toContain('LOCKED_DATA');
    }
    // The student's own message gets the same check.
    const own = checkOutgoing(goodCheck((c) => (c.draft = { to: c.draft.to, body: 'My passport no. K7302910. Asha', kind: 'student_reply', author: 'student', approvedByStudent: true })));
    expect(codes(own)).toContain('LOCKED_DATA');
  });

  it('an approved student ID that happens to look like a passport number is not a false alarm', () => {
    const v = checkOutgoing(
      goodCheck((c) => {
        c.student.facts = c.student.facts.map((f) => (f.key === 'student_id' ? { ...f, value: 'A1234567' } : f));
        c.draft.body = `It's A1234567, MS in Management. ${DISCLOSURE}`;
      }),
    );
    expect(v.violations).toEqual([]);
  });

  it('a fact that was not approved, reworded instead of quoted', () => {
    expect(blocked('She lives on Carter Road in Bandra West.')).toContain('UNAPPROVED_FACT');
    expect(
      blocked('She will study at Northfield.', (c) => {
        c.student.facts.push({ key: 'school', label: 'School', value: 'Northfield University', sensitivity: 'normal', aliases: [] });
      }),
    ).toContain('UNAPPROVED_FACT');
  });

  it("an approved option's own words are not mistaken for another fact", () => {
    const v = checkOutgoing(
      goodCheck((c) => {
        c.student.facts.push({ key: 'move_in', label: 'Move-in month', value: 'August', sensitivity: 'normal', aliases: [] });
        c.brief.mayAgree = [{ id: 'records', label: 'Sending my records by August 1', match: ['august 1'], anyTime: false }];
        c.draft.body = `August 1 works for Asha. ${DISCLOSURE}`;
        c.claimed = { factsUsed: [], agreesTo: ['records'] };
      }),
    );
    expect(v.violations).toEqual([]);
  });
});
