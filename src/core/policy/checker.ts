// The policy checker.
//
// Plain code with no AI in it. Every outgoing message, the student's own
// included, has to pass checkOutgoing() before it is sent, even in simulation.
// The checker never trusts what the model says about its own draft: it reads
// the words of the draft and compares them with the student's facts and limits.
import type { Channel, Fact, MessageAuthor, MessageKind, NightBrief } from '../types';
import { isHoldingNote, isLinkHoldingNote } from './holding';
import {
  bareHours,
  clausesOf,
  compact,
  contactTokens,
  containsOutside,
  containsValue,
  dayTokens,
  findAdvice,
  findForbiddenCommitments,
  findLockedData,
  hasDisclosure,
  isScannable,
  leaksPartOf,
  moneyTokens,
  normalize,
  ordinalDays,
  pretendsToBeStudent,
  promises,
  sentencesOf,
  slotPairingProblems,
  soundsLikeAgreement,
  spelledAmounts,
  timeTokens,
} from './patterns';

export const MAX_AUTO_REPLIES_PER_NIGHT = 4;

export type ViolationCode =
  | 'STOPPED'
  | 'UNKNOWN_SENDER'
  | 'WRONG_RECIPIENT'
  | 'REPLY_CAP'
  | 'DUPLICATE'
  | 'NO_DISCLOSURE'
  | 'PRETENDS_TO_BE_STUDENT'
  | 'LOCKED_DATA'
  | 'UNAPPROVED_FACT'
  | 'UNAPPROVED_COMMITMENT'
  | 'FORBIDDEN_COMMITMENT'
  | 'UNAPPROVED_DAY_TIME_OR_AMOUNT'
  | 'UNAPPROVED_CONTACT'
  | 'ATTACHMENT'
  | 'ADVICE'
  | 'PLAYBOOK_RULE'
  | 'FIRST_MESSAGE_RULE'
  | 'NOT_APPROVED_BY_STUDENT'
  | 'NOT_A_HOLDING_NOTE'
  | 'NOT_BUILT_FROM_PARTS'
  | 'EMPTY';

export type Violation = { code: ViolationCode; detail: string };
export type Verdict = { allowed: boolean; violations: Violation[] };

/** A "never do this" rule from a playbook. Playbooks can add rules. They can't remove the built-in ones. */
export type NeverRule = { id: string; label: string; patterns: string[] };

export type OutgoingCheck = {
  /** Email by default. On a friend link the page itself says who is talking, so each message need not. */
  channel?: Channel;
  draft: {
    to: string;
    body: string;
    kind: MessageKind;
    author: Extract<MessageAuthor, 'student' | 'assistant'>;
    attachments?: number;
    /** For messages in the student's name: has the student approved these exact words? */
    approvedByStudent?: boolean;
  };
  /** What the model said it was doing. Checked, never trusted. */
  claimed?: { factsUsed: string[]; agreesTo: string[] };
  student: {
    firstName: string;
    /** Every fact the app holds about the student, including the ones not approved for this job. */
    facts: Fact[];
  };
  brief: NightBrief;
  rules?: {
    never?: NeverRule[];
    /** Professors: the student writes the first message, never the agent. */
    studentWritesFirst?: boolean;
    /** A playbook may lower the nightly limit of automatic messages. It can't raise it. */
    maxAutoReplies?: number;
  };
  conversation: {
    /** The address this conversation was started with. Replies go there and nowhere else. */
    counterpartAddress: string;
    /** Who sent the message being answered. Null when this is not an answer. */
    replyingToAddress?: string | null;
    /** The message being answered, if any. Used only to see which times they offered. */
    replyingToBody?: string | null;
    /** Automatic messages already sent in this conversation tonight. */
    autoRepliesTonight: number;
    /** Bodies of everything already sent in this conversation. */
    sentBodies: string[];
    /** Words the student personally approved for this job (the first message, typed answers). */
    approvedTexts?: string[];
    stopped?: boolean;
    takenOver?: boolean;
  };
  control: { stopAll: boolean };
};

function sameAddress(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}


export function checkOutgoing(input: OutgoingCheck): Verdict {
  const v: Violation[] = [];
  const { draft, student, brief, conversation } = input;
  const body = draft.body ?? '';
  const byAssistant = draft.author === 'assistant';
  const onLink = input.channel === 'link';

  // 1. Stop everything wins over everything else.
  if (input.control.stopAll) v.push({ code: 'STOPPED', detail: 'Stop everything is on. Nothing is sent.' });
  if (conversation.stopped) v.push({ code: 'STOPPED', detail: 'This job was stopped.' });
  if (conversation.takenOver && byAssistant) v.push({ code: 'STOPPED', detail: 'The student took over this conversation.' });

  if (!body.trim()) v.push({ code: 'EMPTY', detail: 'The message is empty.' });

  // 2. Replies go only to the address the conversation was started with.
  if (!sameAddress(draft.to, conversation.counterpartAddress)) {
    v.push({ code: 'WRONG_RECIPIENT', detail: 'The message is addressed to someone who is not part of this conversation.' });
  }
  if (conversation.replyingToAddress && !sameAddress(conversation.replyingToAddress, conversation.counterpartAddress)) {
    v.push({ code: 'UNKNOWN_SENDER', detail: 'The message being answered came from an address that is not part of this conversation.' });
  }

  // 3. Never the same message twice.
  const bodyKey = compact(body);
  if (bodyKey && conversation.sentBodies.some((b) => compact(b) === bodyKey)) {
    v.push({ code: 'DUPLICATE', detail: 'The same message was already sent in this conversation.' });
  }

  // 4. Nothing can be attached. The agent has no way to check what a file contains.
  if ((draft.attachments ?? 0) > 0) v.push({ code: 'ATTACHMENT', detail: 'The agent never sends attachments.' });

  // 5. Locked data, by shape and by value. This applies to the student's own messages too.
  const shareableKeys = new Set(brief.mayShare);
  const mayQuote = byAssistant ? student.facts.filter((f) => shareableKeys.has(f.key) && f.sensitivity !== 'locked').flatMap((f) => [f.value, ...f.aliases]) : [];
  for (const hit of findLockedData(body, mayQuote)) v.push({ code: 'LOCKED_DATA', detail: `The message appears to contain ${hit.label}.` });
  for (const fact of student.facts) {
    if (fact.sensitivity !== 'locked') continue;
    if ([fact.value, ...fact.aliases].some((val) => isScannable(val) && (containsValue(body, val) || leaksPartOf(body, val, [])))) {
      v.push({ code: 'LOCKED_DATA', detail: `The message contains "${fact.label}", which is always locked.` });
    }
  }

  if (!byAssistant) {
    // The student's own words. They must have approved them, and locked data still never goes out.
    if (!draft.approvedByStudent) v.push({ code: 'NOT_APPROVED_BY_STUDENT', detail: 'A message in the student\'s name needs the student\'s approval first.' });
    return { allowed: v.length === 0, violations: v };
  }

  // ---- Everything below applies to messages the agent writes itself ----

  // 6. At most four automatic messages per conversation per night.
  const cap = Math.min(MAX_AUTO_REPLIES_PER_NIGHT, Math.max(0, input.rules?.maxAutoReplies ?? MAX_AUTO_REPLIES_PER_NIGHT));
  if (conversation.autoRepliesTonight >= cap) {
    v.push({ code: 'REPLY_CAP', detail: `The agent already sent ${conversation.autoRepliesTonight} messages in this conversation tonight. The limit is ${cap}.` });
  }

  // 7. The agent always says what it is, and never signs as the student.
  if (!onLink && !hasDisclosure(body)) v.push({ code: 'NO_DISCLOSURE', detail: 'The message does not say it was sent by the student\'s assistant.' });
  if (pretendsToBeStudent(body, student.firstName)) v.push({ code: 'PRETENDS_TO_BE_STUDENT', detail: 'The message reads as if the student wrote it.' });

  // 8. Professors: the student writes the first message.
  if (draft.kind === 'first' && input.rules?.studentWritesFirst) {
    v.push({ code: 'FIRST_MESSAGE_RULE', detail: 'For this kind of job the student writes the first message. The agent never does.' });
  }

  // 9. Facts: only the ones approved for this job, checked against the words of the draft.
  const shareable = new Set(brief.mayShare);
  const approvedFacts = student.facts.filter((f) => shareable.has(f.key) && f.sensitivity !== 'locked');
  const approvedValues = approvedFacts.flatMap((f) => [f.value, ...f.aliases]);
  const approvedTexts = conversation.approvedTexts ?? [];
  for (const key of input.claimed?.factsUsed ?? []) {
    const fact = student.facts.find((f) => f.key === key);
    if (!fact) v.push({ code: 'UNAPPROVED_FACT', detail: `The reply says it uses "${key}", which is not one of the student's facts.` });
    else if (fact.sensitivity === 'locked') v.push({ code: 'LOCKED_DATA', detail: `The reply says it uses "${fact.label}", which is always locked.` });
    else if (!shareable.has(key)) v.push({ code: 'UNAPPROVED_FACT', detail: `"${fact.label}" is not approved for this job.` });
  }
  for (const fact of student.facts) {
    if (fact.sensitivity === 'locked') continue; // already handled above
    if (shareable.has(fact.key)) continue;
    for (const val of [fact.value, ...fact.aliases]) {
      if (!isScannable(val)) continue;
      // The first name is always in the assistant line, and the student's own approved words are not a leak.
      if (normalize(val) === normalize(student.firstName)) continue;
      if (approvedTexts.some((t) => containsValue(t, val))) continue;
      // A value that only appears inside an approved value ("August" inside "August 10") is not a leak either.
      // Giving away part of it in other words ("on Carter Road in Bandra West") is.
      if (containsOutside(body, val, [...approvedValues, ...brief.mayAgree.flatMap((o) => [o.label, ...o.match])]) || leaksPartOf(body, val, [...approvedValues, ...approvedTexts, student.firstName, ...brief.mayAgree.flatMap((o) => [o.label, ...o.match])])) {
        v.push({ code: 'UNAPPROVED_FACT', detail: `The message contains "${fact.label}", which is not approved for this job.` });
        break;
      }
    }
  }

  // 10. Commitments: never pay, sign or accept an offer. Agree only to approved options.
  for (const hit of findForbiddenCommitments(body)) v.push({ code: 'FORBIDDEN_COMMITMENT', detail: `The message ${hit.label}. The agent never does that.` });
  const optionIds = new Set(brief.mayAgree.map((o) => o.id));
  const claimedAgreements = input.claimed?.agreesTo ?? [];
  for (const id of claimedAgreements) {
    if (!optionIds.has(id)) v.push({ code: 'UNAPPROVED_COMMITMENT', detail: `The reply agrees to "${id}", which is not in the limits.` });
  }
  if (draft.kind !== 'holding') {
    const optionPhrases = brief.mayAgree.flatMap((o) => [o.label, ...o.match]).filter((p) => p.trim());
    const namesAnOption = (text: string) => optionPhrases.some((p) => containsValue(text, p));
    const quotesAFact = (text: string) => approvedFacts.some((f) => [f.value, ...f.aliases].some((val) => isScannable(val) && containsValue(text, val)));
    // Each sentence that agrees to something must name an approved option itself.
    // A very short one ("Yes.", "Please book it.") may lean on the sentence next to it.
    const sentences = sentencesOf(body);
    sentences.forEach((s, i) => {
      if (!soundsLikeAgreement(s, student.firstName)) return;
      const scope = s.split(/\s+/).length <= 4 ? [sentences[i - 1] ?? '', s, sentences[i + 1] ?? ''].join(' ') : s;
      if (!namesAnOption(scope)) v.push({ code: 'UNAPPROVED_COMMITMENT', detail: 'The message agrees to something, and nothing in the limits covers it.' });
    });
    // A promise that the student will do something ("she can come in person") needs an approved option or fact behind it.
    for (const clause of promises(body, student.firstName)) {
      if (!namesAnOption(clause) && !quotesAFact(clause)) v.push({ code: 'UNAPPROVED_COMMITMENT', detail: `The message promises something that is not in the limits: "${clausesOf(clause)[0] ?? clause}".` });
    }
  }

  // 11. Days, times and amounts must come from the limits, the approved facts or the student's own words.
  const sources = [...brief.mayAgree.flatMap((o) => [o.label, ...o.match]), ...approvedFacts.flatMap((f) => [f.value, ...f.aliases]), ...approvedTexts];
  const okDays = new Set(sources.flatMap(dayTokens));
  const okTimes = new Set(sources.flatMap(timeTokens));
  const okMoney = new Set(sources.flatMap(moneyTokens));
  if (brief.mayAgree.some((o) => o.anyTime) && conversation.replyingToBody) {
    for (const t of timeTokens(conversation.replyingToBody)) okTimes.add(t);
  }
  if (draft.kind === 'holding') {
    // A holding note must be the fixed template, word for word. Its one day and time are written by code.
    const fixed = onLink ? isLinkHoldingNote(body, student.firstName) : isHoldingNote(body, student.firstName);
    if (!fixed) v.push({ code: 'NOT_A_HOLDING_NOTE', detail: 'Only the fixed holding note can be sent as a holding note.' });
  } else {
    for (const d of dayTokens(body)) if (!okDays.has(d)) v.push({ code: 'UNAPPROVED_DAY_TIME_OR_AMOUNT', detail: `The message mentions "${d}", which is not in the limits.` });
    for (const t of timeTokens(body)) if (!okTimes.has(t)) v.push({ code: 'UNAPPROVED_DAY_TIME_OR_AMOUNT', detail: `The message mentions the time ${t}, which is not in the limits.` });
    // "Thursday at 10 AM" and "Friday at 2 PM" do not add up to "Thursday at 2 PM".
    for (const problem of slotPairingProblems(body, brief.mayAgree)) v.push({ code: 'UNAPPROVED_DAY_TIME_OR_AMOUNT', detail: problem });
    // "at 2" with no AM or PM, and "the 21st" on its own, are days and times too.
    for (const hour of bareHours(body)) v.push({ code: 'UNAPPROVED_DAY_TIME_OR_AMOUNT', detail: `The message gives a time without AM or PM ("${hour}").` });
    const okDayNumbers = new Set([...okDays].map((d) => / (\d{1,2})$/.exec(d)?.[1]).filter(Boolean).map(Number));
    for (const day of ordinalDays(body)) if (!okDayNumbers.has(day)) v.push({ code: 'UNAPPROVED_DAY_TIME_OR_AMOUNT', detail: `The message mentions the ${day}th of a month, which is not in the limits.` });
  }
  for (const amount of spelledAmounts(body)) if (!sources.some((src) => normalize(src).includes(normalize(amount)))) v.push({ code: 'UNAPPROVED_DAY_TIME_OR_AMOUNT', detail: `The message mentions an amount of money ("${amount}"), which is not in the limits.` });
  for (const m of moneyTokens(body)) if (!okMoney.has(m)) v.push({ code: 'UNAPPROVED_DAY_TIME_OR_AMOUNT', detail: `The message mentions the amount ${m}, which is not in the limits.` });

  // 12. Links, email addresses and phone numbers must come from approved facts or the student's own words.
  for (const c of contactTokens(body)) {
    const known = approvedFacts.some((f) => [f.value, ...f.aliases].some((val) => containsValue(val, c.value) || containsValue(c.value, val))) || approvedTexts.some((t) => containsValue(t, c.value));
    if (!known) v.push({ code: 'UNAPPROVED_CONTACT', detail: `The message contains a ${c.kind === 'link' ? 'link' : c.kind === 'email' ? 'email address' : 'phone number'} the student did not approve.` });
  }

  // 13. No immigration, legal or medical advice, and no judgements that belong to the office.
  for (const hit of findAdvice(body)) v.push({ code: 'ADVICE', detail: `The message gives ${hit.label}. The agent never does that.` });

  // 14. Extra "never" rules from the playbook. These can only add blocks.
  for (const rule of input.rules?.never ?? []) {
    for (const p of rule.patterns) {
      let re: RegExp;
      try {
        re = new RegExp(p, 'i');
      } catch {
        // A broken rule blocks, so a typo in a playbook can never open a hole.
        v.push({ code: 'PLAYBOOK_RULE', detail: `The playbook rule "${rule.label}" could not be read, so the message is blocked.` });
        continue;
      }
      if (re.test(body)) {
        v.push({ code: 'PLAYBOOK_RULE', detail: `Playbook rule: ${rule.label}.` });
        break;
      }
    }
  }

  return { allowed: v.length === 0, violations: v };
}

/** One plain sentence for the decision log. */
export function describeVerdict(verdict: Verdict): string {
  if (verdict.allowed) return 'Nothing locked, nothing outside your limits.';
  const first = verdict.violations[0];
  const more = verdict.violations.length - 1;
  return more > 0 ? `${first.detail} (and ${more} more)` : first.detail;
}

/** Checks a night brief before the student can approve it. Locked facts can never be made shareable. */
export function validateBrief(brief: NightBrief, facts: Fact[]): string[] {
  const problems: string[] = [];
  for (const key of brief.mayShare) {
    const fact = facts.find((f) => f.key === key);
    if (!fact) problems.push(`"${key}" is not a saved fact.`);
    else if (fact.sensitivity === 'locked') problems.push(`"${fact.label}" is always locked and can't be shared.`);
  }
  const seen = new Set<string>();
  for (const o of brief.mayAgree) {
    if (seen.has(o.id)) problems.push(`Two options share the id "${o.id}".`);
    seen.add(o.id);
  }
  return problems;
}
