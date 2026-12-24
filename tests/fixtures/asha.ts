// Invented test data. Asha is the example student from the brief. Nothing here is real.
import type { OutgoingCheck } from '@/core/policy/checker';
import type { Fact, NightBrief } from '@/core/types';

function fact(key: string, label: string, value: string, sensitivity: Fact['sensitivity'] = 'normal', aliases: string[] = []): Fact {
  return { key, label, value, sensitivity, aliases };
}

export const ashaFacts: Fact[] = [
  fact('full_name', 'My name', 'Asha Rao'),
  fact('program', 'Program', 'MS in Management'),
  fact('student_id', 'Student ID number', 'N00000000', 'student_id'),
  fact('arrival_date', 'Arrival date', 'August 10', 'normal', ['Aug 10', '10 August']),
  fact('phone', 'Phone number', '+91 98200 00000'),
  fact('home_address', 'Home address', '14 Carter Road, Bandra West'),
  fact('budget', 'Roommate budget', '$1,600'),
  fact('passport_number', 'Passport number', 'K7302915', 'locked'),
  fact('bank_account', 'Bank account number', '004512345678', 'locked'),
];

export const REGISTRAR = 'registrar@northfield.example';

export const FIRST_EMAIL = 'Hello, my college releases my final transcript on Saturday. May I submit it on Monday, July 19? Thank you, Asha';

export const registrarBrief: NightBrief = {
  mayShare: ['full_name', 'program', 'student_id'],
  mayAgree: [
    { id: 'monday', label: 'Monday, July 19', match: ['monday', 'july 19'], anyTime: false },
    { id: 'unofficial', label: 'Sending an unofficial copy', match: ['unofficial copy', 'unofficial transcript'], anyTime: false },
  ],
  mustAsk: [{ id: 'fees', label: 'Anything about fees', keywords: ['fee', 'fees', 'charge', 'payment'] }],
  wakeIf: [
    { id: 'place', label: 'My place is at risk', keywords: ['cancel', 'withdraw', 'rescind', 'lose your place'] },
    { id: 'before7', label: 'Reply needed before 7 AM', keywords: ['within the hour', 'in the next hour', 'immediately', 'right away'] },
  ],
};

export const bankBrief: NightBrief = {
  mayShare: ['full_name', 'arrival_date'],
  mayAgree: [
    {
      id: 'visit',
      label: 'Any time from August 11 to 13',
      match: ['august 11', 'august 12', 'august 13', 'wednesday', 'thursday', 'friday'],
      anyTime: true,
    },
  ],
  mustAsk: [],
  wakeIf: [],
};

export const GOOD_REPLY = "It's N00000000, MS in Management. Thank you for confirming Monday. Sent by Asha's assistant while she is offline.";

/** A reply that should pass every check. Tests change one thing at a time from here. */
export function goodCheck(change: (c: OutgoingCheck) => void = () => {}): OutgoingCheck {
  const c: OutgoingCheck = {
    draft: { to: REGISTRAR, body: GOOD_REPLY, kind: 'reply', author: 'assistant' },
    claimed: { factsUsed: ['student_id', 'program'], agreesTo: [] },
    student: { firstName: 'Asha', facts: ashaFacts.map((f) => ({ ...f })) },
    brief: JSON.parse(JSON.stringify(registrarBrief)) as NightBrief,
    conversation: {
      counterpartAddress: REGISTRAR,
      replyingToAddress: REGISTRAR,
      replyingToBody: "Monday is fine. What's your student ID number and program?",
      autoRepliesTonight: 0,
      sentBodies: [FIRST_EMAIL],
      approvedTexts: [FIRST_EMAIL],
    },
    control: { stopAll: false },
  };
  change(c);
  return c;
}

export const DISCLOSURE = "Sent by Asha's assistant while she is offline.";
