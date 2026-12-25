// Step three of every reply: check limits. Plain code, no AI.
//
// The model proposes one decision. This code compares it with the night brief
// and with the words of the incoming message. It can only make the decision
// more careful (reply -> hold, anything -> wake). It never makes it bolder.
import { replyDeadline } from './policy/deadline';
import { MAX_REPLANS_PER_NIGHT } from './plan';
import { MAX_AUTO_REPLIES_PER_NIGHT } from './policy/checker';
import { hasPhrase } from './policy/patterns';
import type { Decision, Fact, NightBrief, Topic } from './types';

export function topicHit(text: string, topic: Topic): boolean {
  return topic.keywords.some((k) => hasPhrase(text, k));
}

export type LimitContext = {
  brief: NightBrief;
  /** Every fact the app holds, without values. Only the key, label and sensitivity are needed here. */
  facts: Pick<Fact, 'key' | 'label' | 'sensitivity'>[];
  incomingText: string;
  fromKnownSender: boolean;
  /** True when this job is already waiting for the student. */
  waitingOnStudent: boolean;
  replansTonight: number;
  autoRepliesTonight: number;
  maxAutoReplies?: number;
  /** For "they need an answer before I wake": the moment now, the other side's time zone, and when the student wakes. */
  now?: Date;
  theirTz?: string;
  wakeAt?: Date;
};

export type Enforced = {
  decision: Decision;
  /** One plain sentence for the decision log. */
  note: string;
  /** Every place where code overrode the model. Empty when it agreed. */
  overrides: string[];
};

function lowerFirst(text: string): string {
  // Keep acronyms ("ID", "US") as they are.
  return /^[A-Z][a-z]/.test(text) ? text[0].toLowerCase() + text.slice(1) : text;
}

function describeAllowed(d: Decision, ctx: LimitContext): string {
  const facts = d.factsUsed.map((k) => ctx.facts.find((f) => f.key === k)?.label ?? k);
  const options = d.agreesTo.map((id) => ctx.brief.mayAgree.find((o) => o.id === id)?.label ?? id);
  if (facts.length === 0 && options.length === 0) return 'Nothing to share and nothing to agree to.';
  const parts: string[] = [];
  if (facts.length === 1) parts.push(`${facts[0]} is allowed.`);
  else if (facts.length === 2) parts.push(`${facts[0]} and ${lowerFirst(facts[1])} are both allowed.`);
  else if (facts.length > 2) parts.push(`${facts.slice(0, -1).join(', ')} and ${lowerFirst(facts[facts.length - 1])} are all allowed.`);
  if (options.length === 1) parts.push(`"${options[0]}" is one of the things you said I may agree to.`);
  else if (options.length > 1) parts.push(`${options.map((o) => `"${o}"`).join(' and ')} are things you said I may agree to.`);
  return parts.join(' ');
}

export function enforceLimits(input: Decision, ctx: LimitContext): Enforced {
  let d: Decision = { ...input };
  const overrides: string[] = [];

  const hold = (why: string) => {
    if (d.action !== 'reply') return;
    d = { ...d, action: 'hold', reason: why, factsUsed: [], agreesTo: [], goalMet: false, settled: null, headline: 'Stopped to ask you.', forStudent: null };
    overrides.push(why);
  };

  // An unknown sender is never answered, whatever the model thinks.
  if (!ctx.fromKnownSender) {
    const why = 'This came from an address that is not part of the conversation.';
    const refused = d.action === 'stop';
    // Nothing a stranger writes can settle the job, change the plan or be remembered, whatever the model says.
    if (!refused || d.goalMet || d.settled || d.planChange || Object.keys(d.memo).length > 0) overrides.push(why);
    d = { ...d, action: refused ? 'stop' : 'hold', reason: refused ? d.reason : why, factsUsed: [], agreesTo: [], goalMet: false, settled: null, planChange: null, memo: {} };
  }

  // The student's own wake-up reasons are checked against the words of the message.
  // "They need an answer before I wake" is also worked out from the time the message gives, however it is worded.
  const timed = ctx.brief.wakeIf.find((t) => t.timed);
  const deadline = timed && ctx.now && ctx.theirTz && ctx.wakeAt ? replyDeadline(ctx.incomingText, ctx.now, ctx.theirTz) : null;
  const beforeWake = deadline && ctx.wakeAt && deadline.at.getTime() < ctx.wakeAt.getTime() ? timed : null;
  const wakeTopic = ctx.brief.wakeIf.find((t) => topicHit(ctx.incomingText, t)) ?? beforeWake;
  // A refusal with a flag (a scam that mentions cancelling) stays a refusal. A plain "nothing to answer" does not outrank a wake-up reason.
  if (wakeTopic && ctx.fromKnownSender && d.action !== 'wake' && !(d.action === 'stop' && d.flag)) {
    const why = `You asked to be woken for this: ${lowerFirst(wakeTopic.label)}.`;
    d = { ...d, action: 'wake', reason: why, factsUsed: [], agreesTo: [], goalMet: false, settled: null };
    overrides.push(why);
  }

  // "Must ask me" topics are checked against the words of the message too.
  const askTopic = ctx.brief.mustAsk.find((t) => topicHit(ctx.incomingText, t));
  if (askTopic) hold(`You asked me to check with you first about this: ${lowerFirst(askTopic.label)}.`);

  if (d.action === 'reply') {
    const shareable = new Set(ctx.brief.mayShare);
    for (const key of d.factsUsed) {
      const fact = ctx.facts.find((f) => f.key === key);
      if (!fact) hold('The reply would use something that is not one of your saved facts.');
      else if (fact.sensitivity === 'locked') hold(`${fact.label} is always locked.`);
      else if (!shareable.has(key)) hold(`${fact.label} is not approved for this job.`);
    }
    const options = new Set(ctx.brief.mayAgree.map((o) => o.id));
    if (d.agreesTo.some((id) => !options.has(id))) hold('The reply would agree to something outside your limits.');
    for (const ask of d.reading.asks) {
      if (ask.kind === 'payment') hold('They asked for money. I never pay or agree to pay.');
      if (ask.kind === 'document') hold('They asked for a document. I never send documents.');
      if (ask.kind === 'fact' && ask.ref) {
        const fact = ctx.facts.find((f) => f.key === ask.ref);
        if (fact?.sensitivity === 'locked') hold(`${fact.label} is always locked.`);
        else if (fact && !shareable.has(fact.key)) hold(`${fact.label} is not approved for this job.`);
      }
    }
    if (ctx.waitingOnStudent) hold('This job is already waiting for you.');
    const cap = Math.min(MAX_AUTO_REPLIES_PER_NIGHT, Math.max(0, ctx.maxAutoReplies ?? MAX_AUTO_REPLIES_PER_NIGHT));
    if (ctx.autoRepliesTonight >= cap) hold(`I already sent ${ctx.autoRepliesTonight} messages in this conversation tonight, which is the limit.`);
  }

  // Three plan changes a night, then stop and ask.
  if (d.planChange && ctx.replansTonight >= MAX_REPLANS_PER_NIGHT) {
    const why = `I already changed this plan ${MAX_REPLANS_PER_NIGHT} times tonight, so I stopped to ask you.`;
    d = { ...d, planChange: null };
    if (d.action === 'reply') hold(why);
    else overrides.push(why);
  }

  const note = d.action === 'reply' ? describeAllowed(d, ctx) : d.reason;
  return { decision: d, note, overrides };
}
