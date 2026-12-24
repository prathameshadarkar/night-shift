// A playbook is a settings file, not code. It has the five parts from the brief:
//   1. askFirst     what to ask the student first
//   2. usuallyAsk   what the other side usually asks back
//   3. defaults     default limits (what it may share and agree to)
//   4. never        what it must never do
//   5. sources      which official sources to check
// plus the wording templates for the plan.
//
// A playbook can add rules. It has no field that could remove one: unknown keys
// are rejected, locked facts can't be listed as shareable, and the nightly
// message limit can only be lowered.
import { z } from 'zod';
import { AgreeOptionSchema, BranchOnSchema, TopicSchema } from '../types';

/** Fact keys that are always locked. A playbook that lists one as shareable is refused. */
export const LOCKED_FACT_KEYS = [
  'passport',
  'passport_number',
  'visa',
  'visa_number',
  'sevis_id',
  'ssn',
  'government_id',
  'national_id',
  'aadhaar',
  'pan',
  'tax_id',
  'drivers_license',
  'bank_account',
  'bank_details',
  'card',
  'card_number',
];

const OptionTemplateSchema = AgreeOptionSchema.extend({
  /** Build the option from a date fact: "any day from 1 to 3 days after my arrival date". */
  daysAfterFact: z.object({ fact: z.string(), from: z.number().int(), to: z.number().int() }).nullable().default(null),
});
export type OptionTemplate = z.infer<typeof OptionTemplateSchema>;

const AskFirstSchema = z
  .object({
    id: z.string().min(1),
    /** Only ask when the handoff mentions one of these words. Empty means always. */
    when: z.array(z.string()).default([]),
    question: z.string().min(1),
    yes: z.object({ label: z.string().min(1), option: AgreeOptionSchema.nullable().default(null), branchNo: z.string().nullable().default(null) }).strict(),
    no: z.object({ label: z.string().min(1), branchNo: z.string().nullable().default(null) }).strict(),
  })
  .strict();

const StepTemplateSchema = z
  .object({
    id: z.string().min(1),
    when: z.string().min(1),
    title: z.string().min(1),
    branches: z.array(z.object({ on: BranchOnSchema, then: z.string().min(1) }).strict()).default([]),
  })
  .strict();

const LinkQuestionSchema = z
  .object({
    id: z.string().min(1),
    /** The preference of the student's this question is compared with. */
    topic: z.string().min(1),
    text: z.string().min(1),
    /** The short name of this row on the shortlist: "Budget". Defaults to the topic. */
    short: z.string().min(1).optional(),
    /** "amount": each option stands for a number and the student sets the highest. "choice": the student says which answers are fine. */
    kind: z.enum(['choice', 'amount']).default('choice'),
    /** True when this answer is always shown on a person's card. */
    onCard: z.boolean().default(false),
    options: z
      .array(
        z
          .object({
            id: z.string().min(1),
            label: z.string().min(1),
            /** For "amount" questions: the number this option stands for. */
            amount: z.number().optional(),
            /** How the answer is shown on the shortlist: "$1,500". Defaults to the label. */
            shown: z.string().min(1).optional(),
            /** How to say it when this is not what the student wanted: "Has guests most weekends". */
            differs: z.string().min(1).optional(),
          })
          .strict(),
      )
      .min(2),
    /** Ready-made preferences the student picks from. */
    prefs: z.array(z.object({ id: z.string().min(1), label: z.string().min(1), accept: z.array(z.string()).default([]), max: z.number().optional() }).strict()).default([]),
    /** What is picked to start with on the setup screen. The student can change both. */
    startPref: z.string().optional(),
    /**
     * For a friends link, where the agent may settle on one person who answered "yes":
     * how to say who it is on the page ("{name} is meeting {firstName} at the airport {day}."),
     * to the student ("{name} is meeting you at the airport {day}."), when it moves to someone else,
     * and when nobody is left. A question without these is never settled by the agent.
     */
    settled: z.string().min(1).optional(),
    settledYou: z.string().min(1).optional(),
    moved: z.string().min(1).optional(),
    lost: z.string().min(1).optional(),
    startWeight: z.enum(['must', 'nice', 'dont_mind']).default('dont_mind'),
  })
  .strict();
export type LinkQuestion = z.infer<typeof LinkQuestionSchema>;

export const PlaybookSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    name: z.string().min(1),
    /** Art file in design/art, without ".svg". */
    tile: z.string().regex(/^[a-z0-9-]+$/),
    taskType: z.enum(['office', 'professor', 'friends']),
    channel: z.enum(['email', 'link']),
    /** What to call a job of this kind on the status screen. Empty means the office's own name ("Registrar"). */
    shortTitle: z.string().min(1).nullable().default(null),
    /** The everyday word for who it talks to: "registrar", "branch". */
    counterpart: z.string().min(1),
    /** Words in a handoff that point to this playbook. */
    matchWords: z.array(z.string()).default([]),
    /** Extra words people use for a fact in this kind of job, by fact key: { "phone_model": ["which phone", "handset"] }. */
    words: z.record(z.string(), z.array(z.string())).default({}),
    /** An invented contact for the simulation, used when there is no real lookup. Always shown as a sample. */
    sample: z
      .object({
        contact: z.object({ name: z.string().min(1), address: z.string().min(3), sourceTitle: z.string().min(1), sourceUrl: z.string().min(1) }).strict(),
        /** What the invented contact writes back in the simulation, one after another. Never used with a real contact. */
        replies: z.array(z.object({ delayMinutes: z.number().min(0), text: z.string().min(1), from: z.string().optional() }).strict()).default([]),
      })
      .strict()
      .nullable()
      .default(null),
    /** Things a handoff in this playbook is usually about: "transcript", "form". */
    things: z.array(z.string()).default([]),

    // 1. What to ask the student first
    askFirst: z.array(AskFirstSchema).default([]),
    // 2. What the other side usually asks back
    usuallyAsk: z.array(z.object({ label: z.string().min(1), fact: z.string().nullable().default(null) }).strict()).default([]),
    // 3. Default limits
    defaults: z
      .object({
        /** Facts offered for sharing and switched on to start with. */
        mayShare: z.array(z.string()).default([]),
        /** Facts offered for sharing but switched off until the student turns them on. */
        offerShare: z.array(z.string()).default([]),
        mayAgree: z.array(OptionTemplateSchema).default([]),
        mustAsk: z.array(TopicSchema).default([]),
        wakeIf: z.array(TopicSchema).default([]),
      })
      .strict(),
    // 4. What it must never do
    never: z.array(z.object({ id: z.string().min(1), label: z.string().min(1), patterns: z.array(z.string()).default([]) }).strict()).default([]),
    rules: z
      .object({
        studentWritesFirst: z.boolean().default(false),
        maxNewContactsPerDay: z.number().int().positive().nullable().default(null),
        maxAutoReplies: z.number().int().min(0).max(4).default(4),
        /** When they ask to talk or meet, answer with the meeting times the student approved and nothing else. */
        offerApprovedTimes: z.boolean().default(false),
      })
      .strict()
      .default({ studentWritesFirst: false, maxNewContactsPerDay: null, maxAutoReplies: 4, offerApprovedTimes: false }),
    // 5. Which official sources to check
    sources: z.array(z.object({ what: z.string().min(1), label: z.string().min(1) }).strict()).default([]),

    plan: z.object({ bubble: z.string().min(1), steps: z.array(StepTemplateSchema).min(1) }).strict(),
    /** Used when the handoff is not in the form "ask X if I can Y". The student still approves the words. */
    firstMessage: z.string().nullable().default(null),
    /** Where the student writes the first message herself: questions that draw out something real. Shown to her, never answered for her. */
    writingPrompts: z.array(z.string().min(1)).default([]),
    result: z
      .object({ title: z.string().min(1), detail: z.string(), headline: z.string().min(1), explain: z.string().default('') })
      .strict()
      .nullable()
      .default(null),
    /** Things the other side may say the student needs first, which point to another playbook. */
    mayNeed: z
      .array(
        z
          .object({
            id: z.string().min(1),
            needs: z.string().min(1),
            short: z.string().min(1),
            keywords: z.array(z.string()).min(1),
            playbook: z.string().nullable().default(null),
            suggest: z.string().min(1),
            why: z.string().min(1),
            /** Why it is worth doing tonight, for the evening check-in. */
            whyTonight: z.string().default(''),
          })
          .strict(),
      )
      .default([]),
    whenAskedForDocument: z.object({ label: z.string().min(1), draft: z.string().min(1) }).strict().nullable().default(null),
    /** For playbooks that run on a shared link. */
    link: z
      .object({
        headline: z.string().min(1),
        intro: z.string().min(1),
        questions: z.array(LinkQuestionSchema).default([]),
        /**
         * A household preference (for example women only). It is never asked unless the
         * student switches it on herself. The agent never sets or guesses it.
         */
        household: z
          .object({
            text: z.string().min(1),
            differs: z.string().min(1),
            choices: z.array(z.object({ id: z.string().min(1), label: z.string().min(1) }).strict()).min(1),
          })
          .strict()
          .nullable()
          .default(null),
        /** The message the student shares with the link. */
        shareText: z.string().min(1).default("My assistant can answer questions while I'm asleep."),
        /** For a friends link: what the student is sorting out, in a few words ("an airport pickup {day}"). */
        what: z.string().min(1).optional(),
        /** A fact that goes only to the person chosen for one question, and only after the student approves it herself. */
        onlyForChosen: z.object({ question: z.string().min(1), fact: z.string().min(1), label: z.string().min(1) }).strict().optional(),
        footer: z.string().min(1),
        expiresAfterHours: z.number().positive().default(72),
        deleteAfterDays: z.number().positive().max(30).default(30),
      })
      .strict()
      .nullable()
      .default(null),
    /** When the other side only takes calls, chat or web forms. */
    noEmail: z
      .object({
        why: z.string().min(1),
        script: z.array(z.string().min(1)).min(1),
        haveReady: z.array(z.string().min(1)).default([]),
        /** Who the student has to call, in everyday words: "the electricity company". */
        who: z.string().min(1).optional(),
        /** When their phone line is open, in their own time, so the app can find a time that suits both sides. */
        hours: z
          .object({ days: z.array(z.number().int().min(0).max(6)).min(1), open: z.string().regex(/^\d{1,2}:\d{2}$/), close: z.string().regex(/^\d{1,2}:\d{2}$/) })
          .strict()
          .optional(),
        /** True when the hours above are invented for the simulation. They are then shown as a sample. */
        sampleHours: z.boolean().default(true),
      })
      .strict()
      .nullable()
      .default(null),
  })
  .strict();

export type Playbook = z.infer<typeof PlaybookSchema>;

/** Reads and checks one playbook. Throws with the file name and a plain reason when it is not valid. */
export function validatePlaybook(raw: unknown, fileName: string): Playbook {
  const parsed = PlaybookSchema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw new Error(`Playbook ${fileName} is not valid: ${first.path.join('.') || '(top level)'}: ${first.message}`);
  }
  const p = parsed.data;
  for (const key of [...p.defaults.mayShare, ...p.defaults.offerShare]) {
    if (LOCKED_FACT_KEYS.includes(key)) throw new Error(`Playbook ${fileName} is not valid: "${key}" is always locked and can't be offered for sharing.`);
  }
  for (const rule of p.never) {
    for (const pattern of rule.patterns) {
      try {
        new RegExp(pattern, 'i');
      } catch {
        throw new Error(`Playbook ${fileName} is not valid: the rule "${rule.label}" has a pattern that can't be read.`);
      }
    }
  }
  if (p.channel === 'link' && !p.link) throw new Error(`Playbook ${fileName} is not valid: a link playbook needs a "link" section.`);
  return p;
}

/** Fills {name} slots in a template. An unknown slot becomes nothing. */
export function fill(template: string, vars: Record<string, string | null | undefined>): string {
  return template
    .replace(/\{([A-Za-z][A-Za-z0-9_]*)\}/g, (_, k: string) => vars[k] ?? '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
