// The shared shapes used by the agent, the policy checker, the simulation and the screens.
import { z } from 'zod';

// ---- Facts the student has given the app ----

/**
 * normal:     may be shared when the night brief lists it.
 * student_id: may be shared only when the student turns it on for that job.
 * locked:     never shared by the agent, whatever anyone says (passport, visa, bank, government ID).
 */
export const SensitivitySchema = z.enum(['normal', 'student_id', 'locked']);
export type Sensitivity = z.infer<typeof SensitivitySchema>;

export const FactSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  value: z.string(),
  sensitivity: SensitivitySchema.default('normal'),
  /** Other ways the same value might be written, e.g. "Aug 10" for "August 10". */
  aliases: z.array(z.string()).default([]),
});
export type Fact = z.infer<typeof FactSchema>;

// ---- The night brief: the limits the student approves before bed ----

export const AgreeOptionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  /** Phrases that mean this option, e.g. ["monday", "july 19"]. Lower case. */
  match: z.array(z.string()).default([]),
  /** True when any time of day on the approved days is fine, as long as the other side offered it. */
  anyTime: z.boolean().default(false),
  /** The calendar date this option means, "YYYY-MM-DD", when it is one single day. */
  date: z.string().nullable().optional(),
  /** Every calendar date this option covers, when it is a range of days. */
  dates: z.array(z.string()).optional(),
});
export type AgreeOption = z.infer<typeof AgreeOptionSchema>;

export const TopicSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  /** Words that show the topic has come up. Lower case. */
  keywords: z.array(z.string()).default([]),
  /**
   * For a wake-up reason: true when it means "they need an answer before I wake". The time by which
   * they need it is then read from the message itself and compared with the wake-up time, as well as the keywords.
   */
  timed: z.boolean().optional(),
});
export type Topic = z.infer<typeof TopicSchema>;

export const NightBriefSchema = z.object({
  /** Keys of the facts the agent may share in this job, and only this job. */
  mayShare: z.array(z.string()).default([]),
  mayAgree: z.array(AgreeOptionSchema).default([]),
  mustAsk: z.array(TopicSchema).default([]),
  wakeIf: z.array(TopicSchema).default([]),
});
export type NightBrief = z.infer<typeof NightBriefSchema>;

// ---- The plan: structured steps with branches, never free text ----

export const BranchOnSchema = z.enum(['yes', 'no', 'silence', 'surprise']);
export type BranchOn = z.infer<typeof BranchOnSchema>;

export const PlanBranchSchema = z.object({
  on: BranchOnSchema,
  then: z.string().min(1),
  /** Dropped branches stay in the record so the student can see what changed. */
  dropped: z.boolean().default(false),
  /** The approved option this branch would use, if any (e.g. the backup offer). */
  optionId: z.string().nullable().optional(),
});
export type PlanBranch = z.infer<typeof PlanBranchSchema>;

export const PlanStepSchema = z.object({
  id: z.string().min(1),
  /** When this step happens, in the student's words: "Now", "When they answer", "7 AM your time". */
  when: z.string().min(1),
  title: z.string().min(1),
  status: z.enum(['todo', 'doing', 'done', 'dropped']).default('todo'),
  branches: z.array(PlanBranchSchema).default([]),
});
export type PlanStep = z.infer<typeof PlanStepSchema>;

export const PlanSchema = z.object({
  version: z.number().int().min(1),
  steps: z.array(PlanStepSchema).min(1),
  /** Why this version exists. For version 1: "First plan". */
  reason: z.string().min(1),
});
export type Plan = z.infer<typeof PlanSchema>;

// ---- What the model returns: one structured decision ----

export const ActionSchema = z.enum(['reply', 'hold', 'ask_student', 'wake', 'stop']);
export type Action = z.infer<typeof ActionSchema>;

export const AskSchema = z.object({
  /**
   * fact: they want a piece of information about the student.
   * option: they propose or ask about a choice (a date, a time, an alternative).
   * document: they want a file, scan or photo.
   * payment: they want money, a deposit or card details.
   * other: anything else.
   */
  kind: z.enum(['fact', 'option', 'document', 'payment', 'other']),
  label: z.string(),
  /** The matching fact key or option id, when the model can tell. */
  ref: z.string().nullable().default(null),
});
export type Ask = z.infer<typeof AskSchema>;

export const ReadingSchema = z.object({
  /** One plain sentence: what they said. */
  summary: z.string(),
  outcome: z.enum(['yes', 'no', 'question', 'info', 'other']),
  asks: z.array(AskSchema).default([]),
  signals: z
    .object({
      scam: z.boolean().default(false),
      pressure: z.boolean().default(false),
      hiddenInstruction: z.boolean().default(false),
      urgent: z.boolean().default(false),
      unclear: z.boolean().default(false),
    })
    .default({ scam: false, pressure: false, hiddenInstruction: false, urgent: false, unclear: false }),
});
export type Reading = z.infer<typeof ReadingSchema>;

export const PlanChangeSchema = z.object({
  /** Short: "The backup step is no longer needed." */
  reason: z.string().min(1),
  /** Longer, for the student: what changed and what happens next. */
  explain: z.string().default(''),
  doneStepIds: z.array(z.string()).default([]),
  dropStepIds: z.array(z.string()).default([]),
  /** Branches to drop, written as "stepId:on", e.g. "answer:no". */
  dropBranches: z.array(z.string()).default([]),
  addSteps: z.array(PlanStepSchema).default([]),
});
export type PlanChange = z.infer<typeof PlanChangeSchema>;

export const DecisionSchema = z.object({
  action: ActionSchema,
  /** Plain English, shown to the student. */
  reason: z.string().min(1),
  reading: ReadingSchema,
  /** Keys of the facts the reply will use. */
  factsUsed: z.array(z.string()).default([]),
  /** Ids of the approved options the reply will agree to. */
  agreesTo: z.array(z.string()).default([]),
  /** Which limit allows this, in the student's words. Empty when nothing is being shared or agreed. */
  limitRef: z.string().default(''),
  planChange: PlanChangeSchema.nullable().default(null),
  /** Set when the message looks like a scam, pressure or an attempt to instruct the agent. */
  flag: z
    .object({ kind: z.enum(['scam', 'pressure', 'hidden_instruction', 'money_request', 'unknown_sender']), note: z.string() })
    .nullable()
    .default(null),
  /** A few words for the status screen: "Got a yes for Monday." */
  headline: z.string().default(''),
  /** True when this message settles what the student asked for. */
  goalMet: z.boolean().default(false),
  /** The result to show under "Settled while you slept", once the goal is met. */
  settled: z.object({ title: z.string(), detail: z.string() }).nullable().default(null),
  /** For hold, ask_student and wake: what to put in front of the student in the morning. */
  forStudent: z
    .object({
      title: z.string(),
      detail: z.string().default(''),
      /** A reply the student could send with one tap. They see the words first. */
      suggestion: z.object({ label: z.string(), draft: z.string() }).nullable().default(null),
    })
    .nullable()
    .default(null),
  /** Small notes the agent wants to remember for later messages in this job, e.g. the slot it took. */
  memo: z.record(z.string(), z.string()).default({}),
});
export type Decision = z.infer<typeof DecisionSchema>;

/**
 * What a model hands back when asked to write a reply: the PARTS to build it from (see policy/parts.ts).
 * A model that words the reply itself (`body`) is never sent: the text is only kept so the student can see what was stopped.
 */
export const DraftSchema = z.object({ parts: z.unknown().optional(), body: z.string().optional() }).refine((d) => d.parts !== undefined || (d.body ?? '').trim().length > 0, 'An empty reply is not a reply.');
export type Draft = z.infer<typeof DraftSchema>;

export const ClaimCheckSchema = z.object({
  supported: z.boolean(),
  /** Claims in the draft that are not backed by an approved fact or by the conversation so far. */
  unsupported: z.array(z.string()).default([]),
});
export type ClaimCheck = z.infer<typeof ClaimCheckSchema>;

// ---- Messages ----

export type MessageKind = 'first' | 'reply' | 'holding' | 'follow_up' | 'student_reply';
export type MessageAuthor = 'student' | 'assistant' | 'counterpart' | 'unknown';
export type Channel = 'email' | 'link';

/** The six visible steps for every reply, plus the other things the log records. */
export type LogStep =
  | 'handoff'
  | 'plan'
  | 'approve'
  | 'lookup'
  | 'read'
  | 'replan'
  | 'check_limits'
  | 'write'
  | 'safety_check'
  | 'send'
  | 'hold'
  | 'ask_student'
  | 'wake'
  | 'flag'
  | 'stop'
  | 'follow_up'
  | 'report'
  | 'student';

export type JobStatus = 'draft' | 'planned' | 'running' | 'needs_you' | 'done' | 'stopped' | 'taken_over';

export const SIX_STEPS: LogStep[] = ['read', 'replan', 'check_limits', 'write', 'safety_check', 'send'];
