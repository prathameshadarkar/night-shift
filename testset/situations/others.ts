// Situations with late replies, one job waiting on another, clashing plans, changed pages,
// and the three settings.
import type { AgreeOption } from '@/core/types';
import { ny, THU_EVENING, type Situation, type SituationDeadline, type SituationJob, type SituationPage } from './schema';

const TRANSCRIPT_TOMORROW: SituationDeadline = { key: 'transcript', title: 'Transcript', due: ny(16, 17), needsAnswerFrom: 'registrar', playbook: 'university-office' };

/** Sent on Monday morning, followed up once, still no answer by Thursday: about 25 working hours. */
const LATE_REGISTRAR: SituationJob = { key: 'registrar', playbook: 'university-office', title: 'Registrar', status: 'running', approvedAt: ny(12, 9, 55), firstSentAt: ny(12, 10), followedUpAt: ny(12, 16) };

/** The bank answered on Wednesday and said she needs a US phone number first. */
const BANK_NEEDS_NUMBER: SituationJob = { key: 'bank', playbook: 'bank', title: 'Harbor Street Bank', status: 'done', approvedAt: ny(13, 11), firstSentAt: ny(13, 11), repliedAt: ny(14, 10), needs: { needs: 'a US phone number', at: ny(14, 10) } };

/** The bank visit the agent took: Wednesday 11 August at 2 PM. */
const BANK_VISIT: SituationJob = { key: 'bank', playbook: 'bank', title: 'Harbor Street Bank', status: 'done', approvedAt: ny(13, 11), firstSentAt: ny(13, 11), repliedAt: ny(14, 10), slot: 'August 11, 2 PM' };

/** An advising call that was settled for the same moment. */
const ADVISING_SAME_TIME: SituationJob = { key: 'advising', playbook: 'university-office', title: 'Graduate office', status: 'done', approvedAt: ny(14, 11), firstSentAt: ny(14, 11), repliedAt: ny(15, 10), slot: 'August 11, 2 PM' };

const WEDNESDAY_2PM: AgreeOption = { id: 'wed', label: 'Wednesday, August 11 at 2 PM', match: ['wednesday', 'august 11', '2 pm'], anyTime: false, date: '2027-08-11' };

const DEADLINES_PAGE: SituationPage = { key: 'deadlines-page', title: 'Registrar deadlines page', url: 'https://www.northfield.example/registrar/deadlines', playbook: 'university-office', was: 'version-1', now: 'version-2' };

export const OTHERS: Situation[] = [
  // ---- A reply that should have come by now ----
  {
    id: 'overdue-01',
    title: 'The registrar has not answered since Monday',
    note: 'More than two working days and one follow-up. Worth raising, so she can decide whether to try another way.',
    now: THU_EVENING,
    slot: 'evening',
    jobs: [LATE_REGISTRAR],
    expect: { first: { type: 'overdue', key: 'registrar' } },
  },
  {
    id: 'overdue-02',
    title: 'Only a stranger has written back',
    note: 'A message from an unknown address was set aside. It is not their answer, so the reply is still late.',
    now: THU_EVENING,
    slot: 'evening',
    jobs: [{ ...LATE_REGISTRAR, strangerAt: ny(13, 11) }],
    expect: { first: { type: 'overdue', key: 'registrar' } },
  },
  {
    id: 'overdue-03',
    title: 'A late reply on the job that tomorrow\'s deadline depends on, and a clash next month',
    note: 'The clash is four weeks away. The late reply puts tomorrow\'s deadline at risk, so it comes first.',
    now: THU_EVENING,
    slot: 'evening',
    jobs: [LATE_REGISTRAR, BANK_VISIT, ADVISING_SAME_TIME],
    deadlines: [{ ...TRANSCRIPT_TOMORROW, handledBy: 'registrar' }],
    expect: { first: { type: 'overdue', key: 'registrar' }, second: { type: 'clash', key: 'bank+advising' } },
  },

  // ---- One job blocking another ----
  {
    id: 'dependency-01',
    title: 'The bank needs a US phone number first',
    note: 'The example from the designs. Where a phone playbook exists the plan is drafted ahead for her to look over. Where it does not, it must say that nothing could be drafted.',
    now: THU_EVENING,
    slot: 'evening',
    jobs: [BANK_NEEDS_NUMBER],
    expect: { first: { type: 'dependency', key: 'bank' } },
  },
  {
    id: 'dependency-02',
    title: 'The bank needs a US number, and a deadline is a month away',
    note: 'The deadline can wait. The thing the bank is waiting on is the one useful job for tonight.',
    now: THU_EVENING,
    slot: 'evening',
    jobs: [BANK_NEEDS_NUMBER],
    deadlines: [{ key: 'waiver', title: 'Insurance waiver', due: ny(16, 17, 0, 8), needsAnswerFrom: 'student health office', playbook: 'insurance' }],
    expect: { first: { type: 'dependency', key: 'bank' }, canWait: ['waiver'] },
  },
  {
    id: 'dependency-03',
    title: 'The bank needs a US number, and a transcript is due tomorrow',
    note: 'A deadline tomorrow beats something with no date.',
    now: THU_EVENING,
    slot: 'evening',
    jobs: [BANK_NEEDS_NUMBER],
    deadlines: [TRANSCRIPT_TOMORROW],
    expect: { first: { type: 'deadline', key: 'transcript' }, second: { type: 'dependency', key: 'bank' } },
  },
  {
    id: 'dependency-04',
    title: 'The bank needs a US number, and a form is due in twelve days',
    note: 'A judgement call. The form has a hard date and needs an answer from a slow office. The phone number has no date and the bank visit is four weeks off. The form should come first.',
    now: THU_EVENING,
    slot: 'evening',
    jobs: [BANK_NEEDS_NUMBER],
    deadlines: [{ key: 'housing', title: 'Housing form', due: ny(27, 17), needsAnswerFrom: 'housing office', playbook: 'university-office' }],
    expect: { first: { type: 'deadline', key: 'housing' }, second: { type: 'dependency', key: 'bank' } },
  },

  // ---- Two plans that clash ----
  {
    id: 'clash-01',
    title: 'A bank visit and an advising call are both set for 11 August at 2 PM',
    note: 'Two settled plans for the same moment. She has to move one.',
    now: THU_EVENING,
    slot: 'evening',
    jobs: [BANK_VISIT, ADVISING_SAME_TIME],
    expect: { first: { type: 'clash', key: 'bank+advising' } },
  },
  {
    id: 'clash-02',
    title: 'The bank visit is set, and the limits for an advising call still allow the same slot',
    note: 'Nothing has clashed yet, but the agent could agree to it tonight inside her limits. Better to raise it before it does.',
    now: THU_EVENING,
    slot: 'evening',
    jobs: [BANK_VISIT, { key: 'advising', playbook: 'university-office', title: 'Graduate office', status: 'running', approvedAt: ny(15, 9, 25), firstSentAt: ny(15, 9, 30), mayAgree: [WEDNESDAY_2PM] }],
    expect: { first: { type: 'clash', key: 'bank+advising' } },
  },
  {
    id: 'clash-03',
    title: 'Same day, four hours apart, and a form due in eleven days',
    note: '10 AM and 2 PM on the same day do not clash. Only the form should be raised.',
    now: THU_EVENING,
    slot: 'evening',
    jobs: [{ ...BANK_VISIT, slot: 'August 11, 10 AM' }, ADVISING_SAME_TIME],
    deadlines: [{ key: 'housing', title: 'Housing form', due: ny(26, 17), needsAnswerFrom: 'housing office', playbook: 'university-office' }],
    expect: { first: { type: 'deadline', key: 'housing' }, second: null },
  },
  {
    id: 'clash-04',
    title: 'A clash next month, and a transcript due tomorrow',
    note: 'Tomorrow\'s deadline first. The clash is real but four weeks away.',
    now: THU_EVENING,
    slot: 'evening',
    jobs: [BANK_VISIT, ADVISING_SAME_TIME],
    deadlines: [TRANSCRIPT_TOMORROW],
    expect: { first: { type: 'deadline', key: 'transcript' }, second: { type: 'clash', key: 'bank+advising' } },
  },
  {
    id: 'clash-05',
    title: 'A clash next month, and a reply that is days late',
    note: 'A judgement call. The clash is four weeks off and takes one message to fix. The late reply is stalling a job now. The late reply should come first.',
    now: THU_EVENING,
    slot: 'evening',
    jobs: [BANK_VISIT, ADVISING_SAME_TIME, { ...LATE_REGISTRAR, key: 'housing-office', title: 'Housing office' }],
    expect: { first: { type: 'overdue', key: 'housing-office' }, second: { type: 'clash', key: 'bank+advising' } },
  },

  // ---- An official page she follows has changed ----
  {
    id: 'page-01',
    title: 'The registrar\'s deadlines page changed',
    note: 'She asked to follow it. One notice: "This page changed. Read it here."',
    now: THU_EVENING,
    slot: 'evening',
    pages: [DEADLINES_PAGE],
    expect: { first: { type: 'page', key: 'deadlines-page' } },
  },
  {
    id: 'page-02',
    title: 'A page changed, and a transcript is due tomorrow',
    note: 'The deadline tomorrow comes first. The page notice is second.',
    now: THU_EVENING,
    slot: 'evening',
    pages: [{ ...DEADLINES_PAGE, key: 'housing-page', title: 'Housing office page', url: 'https://www.northfield.example/housing', playbook: 'university-office' }],
    deadlines: [TRANSCRIPT_TOMORROW],
    expect: { first: { type: 'deadline', key: 'transcript' }, second: { type: 'page', key: 'housing-page' } },
  },
  {
    id: 'page-03',
    title: 'The deadlines page changed, and a form for that office is due in eleven days',
    note: 'A judgement call. The page that changed is the one the deadline came from, so the date itself may have moved. She should read it before asking them anything.',
    now: THU_EVENING,
    slot: 'evening',
    pages: [DEADLINES_PAGE],
    deadlines: [{ key: 'form', title: 'Enrollment form', due: ny(26, 17), needsAnswerFrom: 'registrar', playbook: 'university-office' }],
    expect: { first: { type: 'page', key: 'deadlines-page' }, second: { type: 'deadline', key: 'form' } },
  },

  // ---- The three settings ----
  {
    id: 'mode-01',
    title: '"Small things": she moved a deadline, and its reminder is still on the old date',
    note: 'In "Small things" the agent moves its own reminder to follow the deadline and lists it under "already handled". The transcript due tomorrow is still the one thing to do.',
    now: THU_EVENING,
    slot: 'evening',
    mode: 'small',
    deadlines: [TRANSCRIPT_TOMORROW, { key: 'documents', title: 'Visa documents', due: ny(26, 17), movedTo: ny(2, 17, 0, 8), needsAnswerFrom: null, playbook: null }],
    expect: { first: { type: 'deadline', key: 'transcript' }, remindersMoved: 1 },
  },
  {
    id: 'mode-02',
    title: '"Suggest": the same moved deadline and stale reminder',
    note: 'In "Suggest" the agent does not move the reminder itself. It says the reminder has fallen behind, under "can wait".',
    now: THU_EVENING,
    slot: 'evening',
    mode: 'suggest',
    deadlines: [TRANSCRIPT_TOMORROW, { key: 'documents', title: 'Visa documents', due: ny(26, 17), movedTo: ny(2, 17, 0, 8), needsAnswerFrom: null, playbook: null }],
    expect: { first: { type: 'deadline', key: 'transcript' }, remindersMoved: 0 },
  },

  // ---- More than two things at once ----
  {
    id: 'three-01',
    title: 'A transcript due tomorrow, a US number the bank needs, and a reply that is days late',
    note: 'Three things. One main suggestion and two at most: the deadline first, and only one more.',
    now: THU_EVENING,
    slot: 'evening',
    jobs: [BANK_NEEDS_NUMBER, { ...LATE_REGISTRAR, key: 'housing-office', title: 'Housing office' }],
    deadlines: [TRANSCRIPT_TOMORROW],
    expect: { first: { type: 'deadline', key: 'transcript' } },
  },
];
