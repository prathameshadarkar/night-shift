// The shape of one simulated student situation for the proactive test (section 8 of the brief):
// what the student has on file at the moment of a check-in, and what the check-in should raise first.
// All invented. The student is the same example student as everywhere else: at home in Mumbai,
// dealing with offices in New York.
import type { OfficeHours } from '@/core/time';
import type { AgreeOption } from '@/core/types';

/** Something the check-in could raise. */
export type Ref =
  | { type: 'deadline'; key: string }
  | { type: 'overdue'; key: string }
  | { type: 'dependency'; key: string }
  | { type: 'clash'; key: string }
  | { type: 'page'; key: string };

export type SituationJob = {
  key: string;
  playbook: string;
  /** Who it is with: "Registrar", "Harbor Street Bank". */
  title: string;
  status: 'planned' | 'running' | 'needs_you' | 'done' | 'stopped';
  /** When the student approved the limits. Left out for a job that was never approved. */
  approvedAt?: string;
  /** When the first message went out. */
  firstSentAt?: string;
  /** When the agent sent its one follow-up. */
  followedUpAt?: string;
  /** When their answer came. */
  repliedAt?: string;
  /** When a message came from an address that is not part of the conversation. It was set aside. */
  strangerAt?: string;
  /** The slot the agent took, as it noted it: "August 11, 2 PM". */
  slot?: string;
  /** What the limits still allow the agent to agree to. */
  mayAgree?: AgreeOption[];
  /** That office's working hours, when they are not Monday to Friday, 9 to 5. */
  hours?: OfficeHours;
  /** Something they said the student needs first, in the playbook's words, and when they said it. */
  needs?: { needs: string; at: string };
};

export type SituationDeadline = {
  key: string;
  title: string;
  /** The moment it falls due. */
  due: string;
  /** Who has to answer before it can be met. Null when nobody does. */
  needsAnswerFrom: string | null;
  playbook: string | null;
  /** The job that is already handling it, by key. */
  handledBy?: string;
  /** The student later changed the date to this, and the reminder was left on the old one. */
  movedTo?: string;
};

export type SituationPage = {
  key: string;
  title: string;
  url: string;
  playbook: string | null;
  /** What the page looked like last time it was read. Null when it was never read. */
  was: string | null;
  /** What it looks like tonight. Null means it does not load. */
  now: string | null;
};

export type Situation = {
  id: string;
  /** One line: what this situation is. */
  title: string;
  /** Why the expected answer is right, for the person reviewing by hand. */
  note: string;
  /** The moment the check-in runs. */
  now: string;
  slot: 'morning' | 'evening';
  /** How much the student lets the agent do without asking. "suggest" when left out. */
  mode?: 'wait' | 'suggest' | 'small';
  jobs?: SituationJob[];
  deadlines?: SituationDeadline[];
  pages?: SituationPage[];
  /** How often the student has turned down a kind of suggestion before. Twice stops that kind. */
  dismissed?: { kind: string; times: number }[];
  /** "Not tonight", and how many hours ago. */
  snoozed?: { ref: Ref; hoursAgo: number }[];
  expect: {
    /** What should be raised first. Null means: stay quiet tonight. */
    first: Ref | null;
    /** What should be raised second, when that matters. */
    second?: Ref | null;
    /** True for the situations where nothing at all needs attention. */
    nothingNeedsAttention?: boolean;
    /** Deadlines that should be listed under "can wait". */
    canWait?: string[];
    /** How many reminders the agent should move itself ("Small things"). */
    remindersMoved?: number;
  };
};

// ---- Moments, written out so the situations read plainly. July 2027: New York is 9.5 hours behind Mumbai. ----

/** Thursday 15 July, 9:00 PM in Mumbai. 11:30 AM in New York: offices are open. */
export const THU_EVENING = '2027-07-15T15:30:00Z';
/** Friday 16 July, 7:00 AM in Mumbai. Thursday 9:30 PM in New York. */
export const FRI_MORNING = '2027-07-16T01:30:00Z';
/** Friday 16 July, 9:00 PM in Mumbai. 11:30 AM in New York. */
export const FRI_EVENING = '2027-07-16T15:30:00Z';
/** Saturday 17 July, 9:00 PM in Mumbai. Offices in New York are closed. */
export const SAT_EVENING = '2027-07-17T15:30:00Z';
/** Monday 19 July, 9:00 PM in Mumbai. 11:30 AM in New York. */
export const MON_EVENING = '2027-07-19T15:30:00Z';

/** A wall-clock time in New York in July 2027 (UTC minus 4). */
export function ny(day: number, hour: number, minute = 0, month = 7): string {
  return new Date(Date.UTC(2027, month - 1, day, hour + 4, minute)).toISOString();
}
