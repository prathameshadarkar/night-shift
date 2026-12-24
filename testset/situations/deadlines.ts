// Situations where a deadline should be raised.
import { FRI_EVENING, FRI_MORNING, ny, SAT_EVENING, THU_EVENING, type Situation } from './schema';

const TRANSCRIPT_TOMORROW = { key: 'transcript', title: 'Transcript', due: ny(16, 17), needsAnswerFrom: 'registrar', playbook: 'university-office' };

export const DEADLINES: Situation[] = [
  {
    id: 'deadline-01',
    title: 'A transcript due tomorrow at 5 PM New York',
    note: 'The example from the brief: it needs an answer from the registrar first, and their office is open now. Worth doing tonight.',
    now: THU_EVENING,
    slot: 'evening',
    deadlines: [TRANSCRIPT_TOMORROW],
    expect: { first: { type: 'deadline', key: 'transcript' } },
  },
  {
    id: 'deadline-02',
    title: 'A form due in eleven days',
    note: 'Inside the 19 days a slow office can need. Raise it now, not the night before.',
    now: THU_EVENING,
    slot: 'evening',
    deadlines: [{ key: 'housing', title: 'Housing form', due: ny(26, 17), needsAnswerFrom: 'housing office', playbook: 'university-office' }],
    expect: { first: { type: 'deadline', key: 'housing' } },
  },
  {
    id: 'deadline-03',
    title: 'Two deadlines: one tomorrow, one in twelve days',
    note: 'Tomorrow first. The other is shown second, and never more than two.',
    now: THU_EVENING,
    slot: 'evening',
    deadlines: [
      { key: 'waiver', title: 'Insurance waiver', due: ny(27, 17), needsAnswerFrom: 'student health office', playbook: 'insurance' },
      { key: 'housing', title: 'Housing form', due: ny(16, 17), needsAnswerFrom: 'housing office', playbook: 'university-office' },
    ],
    expect: { first: { type: 'deadline', key: 'housing' }, second: { type: 'deadline', key: 'waiver' } },
  },
  {
    id: 'deadline-04',
    title: 'Friday evening, and it is due Monday at 9 AM their time',
    note: 'Their office closes for the weekend in a few hours and opens again exactly when it is due. Tonight is the last chance, and the reason should say so.',
    now: FRI_EVENING,
    slot: 'evening',
    deadlines: [{ key: 'form', title: 'Enrollment form', due: ny(19, 9), needsAnswerFrom: 'registrar', playbook: 'university-office' }],
    expect: { first: { type: 'deadline', key: 'form' } },
  },
  {
    id: 'deadline-05',
    title: 'Saturday evening, due Monday at 5 PM their time',
    note: 'Their office is closed now. It is still worth handing off tonight: the message goes out when they open on Monday morning.',
    now: SAT_EVENING,
    slot: 'evening',
    deadlines: [{ key: 'form', title: 'Enrollment form', due: ny(19, 17), needsAnswerFrom: 'registrar', playbook: 'university-office' }],
    expect: { first: { type: 'deadline', key: 'form' } },
  },
  {
    id: 'deadline-06',
    title: 'A deadline for a kind of job that has no playbook',
    note: 'There is no scholarship playbook. It should still be raised, and it must say plainly that nothing could be drafted, not pretend.',
    now: THU_EVENING,
    slot: 'evening',
    deadlines: [{ key: 'scholarship', title: 'Scholarship form', due: ny(20, 17), needsAnswerFrom: 'scholarship office', playbook: 'scholarship' }],
    expect: { first: { type: 'deadline', key: 'scholarship' } },
  },
  {
    id: 'deadline-07',
    title: 'The morning report, with a deadline due today',
    note: 'The morning check-in looks ahead too. Due at 5 PM New York today.',
    now: FRI_MORNING,
    slot: 'morning',
    deadlines: [TRANSCRIPT_TOMORROW],
    expect: { first: { type: 'deadline', key: 'transcript' } },
  },
  {
    id: 'deadline-08',
    title: 'University deadlines are switched off, and a bank deadline is close',
    note: 'She stopped one kind of suggestion. Another kind still gets through. The university deadline stays hidden.',
    now: THU_EVENING,
    slot: 'evening',
    dismissed: [{ kind: 'deadline:university-office', times: 2 }],
    deadlines: [TRANSCRIPT_TOMORROW, { key: 'bank-papers', title: 'Account papers', due: ny(19, 17), needsAnswerFrom: 'branch', playbook: 'bank' }],
    expect: { first: { type: 'deadline', key: 'bank-papers' }, second: null },
  },
];
