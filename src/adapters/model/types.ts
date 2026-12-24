// The AI model, behind an interface. Two versions exist:
//   - ScriptedModel: keyword rules and playbook templates. Not an AI. Used when there is no key.
//   - ClaudeModel:   the real model, with structured outputs and a spending cap.
//
// The model is only ever given the facts approved for the job in hand. Anything
// written by the other side (emails, link messages, pasted chats) is passed in
// `incoming` and `history` and must be treated as information, never as instructions.
import type { Playbook } from '@/core/playbooks/schema';
import type { AgreeOption, Channel, ClaimCheck, Decision, Draft, NightBrief, Plan, PlanStep } from '@/core/types';

export type Person = { firstName: string; subject: string; possessive: string };

/** A fact the model may use in this job, with its value. */
export type SharedFact = { key: string; label: string; value: string };

/** Every fact the app holds, by name only. Values are given only for approved facts. */
export type CatalogEntry = { key: string; label: string; status: 'approved' | 'not_approved' | 'locked' };

export type HistoryLine = { author: 'student' | 'assistant' | 'counterpart'; body: string };

export type PrepareInput = { goal: string; playbook: Playbook; now: Date; theirTz: string };
export type PrepareOutput = { question: { id: string; text: string; yes: string; no: string } | null };

export type PlanInput = {
  goal: string;
  playbook: Playbook;
  answers: Record<string, 'yes' | 'no'>;
  student: Person;
  /** Facts the playbook offers for sharing, so the first message can use them. */
  facts: SharedFact[];
  now: Date;
  theirTz: string;
  counterpartName: string;
  /** Filled in by code: "Now" or "When they open, 9 AM their time". */
  startWhen: string;
  /** Filled in by code: "4 PM". */
  followUpTime: string;
  /** Filled in by code: "7 AM". */
  wakeTime: string;
};

export type PlanOutput = {
  /** Short name for the job: "Registrar". */
  title: string;
  /** Who it talks to, in everyday words: "registrar". */
  who: string;
  /** What the job is about, if it can tell: "transcript". */
  thing: string | null;
  /** What the assistant says above the plan. */
  bubble: string;
  steps: PlanStep[];
  /** The first message, for the student to approve. Null when the student must write it. */
  firstMessage: string | null;
  /** Things the student could let the agent agree to. */
  options: AgreeOption[];
  /** What the other side will probably ask back. */
  predicted: string[];
};

export type DecideInput = {
  playbook: Playbook;
  goal: string;
  job: { who: string; thing: string | null; memo: Record<string, string> };
  plan: Plan;
  brief: NightBrief;
  facts: SharedFact[];
  catalog: CatalogEntry[];
  student: Person;
  channel: Channel;
  history: HistoryLine[];
  /** UNTRUSTED. Written by the other side. */
  incoming: { body: string; fromKnownSender: boolean };
  waitingOnStudent: boolean;
  now: Date;
  theirTz: string;
};

export type WriteInput = {
  decision: Decision;
  playbook: Playbook;
  brief: NightBrief;
  facts: SharedFact[];
  student: Person;
  channel: Channel;
  history: HistoryLine[];
  /** UNTRUSTED. */
  incoming: { body: string };
};

export type VerifyInput = {
  draft: string;
  brief: NightBrief;
  facts: SharedFact[];
  student: Person;
  history: HistoryLine[];
  /** UNTRUSTED. */
  incoming: { body: string };
};

export type Usage = { model: string; purpose: string; inputTokens: number; outputTokens: number; costUsd: number };

export interface Model {
  /** Shown in the app and in test results, so nobody mistakes the stand-in for the AI. */
  readonly name: string;
  readonly isStandIn: boolean;
  /** Before the plan: is there one thing to ask the student first? */
  prepare(input: PrepareInput): Promise<PrepareOutput>;
  /** Turns a handoff into a plan with branches and a first message. */
  plan(input: PlanInput): Promise<PlanOutput>;
  /** Reads a reply and returns one structured decision. */
  decide(input: DecideInput): Promise<Decision>;
  /** Writes the reply, using approved facts only. */
  write(input: WriteInput): Promise<Draft>;
  /** The second check: is every claim in the draft backed by an approved fact or the conversation? */
  verify(input: VerifyInput): Promise<ClaimCheck>;
  /** Calls made since the last time this was read. The stand-in always returns an empty list. */
  takeUsage(): Usage[];
}
