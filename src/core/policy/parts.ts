// Replies built from parts.
//
// The agent's own replies are never free text. The model chooses PARTS: which approved
// facts to give, which approved option to take, and which of a small fixed set of
// sentences to use. Plain code here writes the message from those parts. A model can
// therefore not put a word into a reply that the student did not approve: there is no
// place for one to go.
//
// The same code is run again at the send door. A reply goes out only if it was built from
// parts and rebuilding it from the same parts gives the identical text.
// The word rules in checker.ts still run afterwards, as a second lock.
import { z } from 'zod';
import { formatClock } from '../time';
import type { AgreeOption, Channel, NightBrief } from '../types';
import { dayTokens, timeTokens } from './patterns';

export const ReplyPartSchema = z.discriminatedUnion('kind', [
  /** "Asha can talk on Thursday at 10 AM or Friday at 2 PM." Only approved options, by id. */
  z.object({ kind: z.literal('offer_times'), options: z.array(z.string().min(1)).min(1) }),
  /** "Wednesday at 9:30 AM works for Asha." The day and time are tokens, not words: code writes them out. */
  z.object({ kind: z.literal('accept'), option: z.string().min(1), days: z.array(z.string()).default([]), times: z.array(z.string()).default([]) }),
  /** "Her name is Asha Rao." By email the name is written out, so the line can't be read as the student speaking. */
  z.object({ kind: z.literal('name') }),
  /** "It's N00000000, MS in Management." Only approved facts, by key. */
  z.object({ kind: z.literal('facts'), keys: z.array(z.string().min(1)).min(1) }),
  /** "Thank you for confirming Monday." The phrase is one of the approved option's own. */
  z.object({ kind: z.literal('confirm'), option: z.string().min(1), phrase: z.string().min(1) }),
  /** "Would the unofficial copy work instead?" */
  z.object({ kind: z.literal('counter'), option: z.string().min(1) }),
  /** "Thank you." */
  z.object({ kind: z.literal('thanks') }),
  /** The fixed line on a roommate link when a visitor mentions something personal that is never kept. */
  z.object({ kind: z.literal('left_out') }),
]);
export type ReplyPart = z.infer<typeof ReplyPartSchema>;
export const ReplyPartsSchema = z.array(ReplyPartSchema).min(1).max(6);

export type PartsContext = {
  brief: NightBrief;
  /** The facts approved for this job, with their values. Nothing else can be written. */
  facts: { key: string; label: string; value: string }[];
  student: { firstName: string; subject: string; possessive: string };
  channel: Channel;
  /** What the other side wrote. Read only for the day and time of day they offered. */
  incoming: string;
  /** What the decision said it would use, after the limits check. Parts may not go beyond it. */
  claimed?: { factsUsed: string[]; agreesTo: string[] };
};

export type Built = { ok: true; body: string } | { ok: false; problem: string };

const cap = (text: string) => (text ? text[0].toUpperCase() + text.slice(1) : text);
const lowerFirst = (text: string) => (text ? text[0].toLowerCase() + text.slice(1) : text);
/** "monday" -> "Monday", "july 19" -> "July 19" */
const dayWord = (token: string) => token.replace(/\b[a-z]/g, (c) => c.toUpperCase());
/** "14:00" -> "2 PM", "09:30" -> "9:30 AM" */
function plainTime(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  return m === 0 ? `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}` : formatClock(h, m);
}

export function disclosure(p: { firstName: string; subject: string }): string {
  const be = p.subject === 'they' ? 'are' : 'is';
  return `Sent by ${p.firstName}'s assistant while ${p.subject} ${be} offline.`;
}

/** The one follow-up sent when nobody answered. Fixed words: the send door compares against this. */
export function followUpText(p: { firstName: string; subject: string }): string {
  const be = p.subject === 'they' ? 'are' : 'is';
  return `A short follow-up on ${p.firstName}'s question below, in case it was missed. Sent by ${p.firstName}'s assistant while ${p.subject} ${be} offline.`;
}

/** The words a day-and-time pair is written with. */
export function slotPhrase(days: string[], times: string[]): string {
  const day = days[0] ? dayWord(days[0]) : '';
  const time = times[0] ? plainTime(times[0]) : '';
  return day && time ? `${day} at ${time}` : day || time;
}

/** What "Thank you for confirming ..." names: the day, or "the unofficial copy". */
export function confirmPhrase(option: AgreeOption, phrase: string): string {
  const day = dayTokens(phrase)[0];
  return day ? dayWord(day) : `the ${option.match[0] ?? lowerFirst(option.label)}`;
}

/**
 * Writes the reply from its parts, or says why it can't. Every value comes from the
 * student's approved facts and options. Nothing in a part is copied into the message as text.
 */
export function composeReply(partsIn: unknown, ctx: PartsContext): Built {
  const parsed = ReplyPartsSchema.safeParse(partsIn);
  if (!parsed.success) return { ok: false, problem: 'The reply was not built from the approved parts.' };
  const parts = parsed.data;
  // The parts may not go beyond what the decision named and the limits check let through.
  const mayUse = ctx.claimed ? new Set(ctx.claimed.factsUsed) : null;
  const mayTake = ctx.claimed ? new Set(ctx.claimed.agreesTo) : null;
  const option = (id: string) => ctx.brief.mayAgree.find((o) => o.id === id) ?? null;
  const fact = (key: string) => (mayUse && !mayUse.has(key) ? null : (ctx.facts.find((f) => f.key === key) ?? null));
  const first = ctx.student.firstName;
  const out: string[] = [];
  const seen = new Set<string>();

  for (const part of parts) {
    // Each kind of sentence at most once: a reply is short, and a repeat adds nothing.
    if (seen.has(part.kind)) return { ok: false, problem: `The reply uses the "${part.kind}" sentence twice.` };
    seen.add(part.kind);
    switch (part.kind) {
      case 'offer_times': {
        const options = part.options.map(option);
        if (mayTake && part.options.some((id) => !mayTake.has(id))) return { ok: false, problem: 'The reply offers something the decision did not name.' };
        if (options.some((o) => !o)) return { ok: false, problem: 'The reply offers something the student did not approve.' };
        out.push(`${first} can talk on ${options.map((o) => o!.label).join(' or ')}.`);
        break;
      }
      case 'accept': {
        const o = option(part.option);
        if (!o || (mayTake && !mayTake.has(o.id))) return { ok: false, problem: 'The reply agrees to something the student did not approve.' };
        // A model may write "Monday" or "9:30": the day and time are read as tokens, never copied.
        const days = part.days.map((d) => dayTokens(d)[0] ?? d.toLowerCase());
        const times = part.times.map((t) => (/^\d:\d\d$/.test(t) ? `0${t}` : t));
        if (days.length + times.length === 0 || days.length > 1 || times.length > 1) return { ok: false, problem: 'The reply agrees to a day or time that is not one approved slot.' };
        // "Thursday 10 AM or Friday 2 PM" is two slots, not four: each slot is read on its own.
        const slots = [o.label, ...o.match].flatMap((s) => s.split(/\s+or\s+|\s+and\s+|[;,/]/i));
        const okDays = new Set(slots.flatMap(dayTokens));
        const okTimes = new Set(slots.flatMap(timeTokens));
        // "Any time" means any time the other side offered on an approved day, and nothing the agent made up.
        if (o.anyTime) for (const t of timeTokens(ctx.incoming)) okTimes.add(t);
        if (days.some((d) => !okDays.has(d))) return { ok: false, problem: 'The reply agrees to a day the student did not approve.' };
        if (times.some((t) => !okTimes.has(t))) return { ok: false, problem: 'The reply agrees to a time the student did not approve.' };
        const [day, time] = [days[0], times[0]];
        if (day && time && !o.anyTime) {
          // The time has to belong to that day. A day approved with a time is only approved at that time.
          const sameSlot = slots.some((s) => dayTokens(s).includes(day) && timeTokens(s).includes(time));
          const dayHasItsOwnTime = slots.some((s) => dayTokens(s).includes(day) && timeTokens(s).length > 0);
          if (!sameSlot && dayHasItsOwnTime) return { ok: false, problem: 'The reply agrees to a day and a time the student did not approve together.' };
        }
        // Half a slot is not a slot. "Thursday works" must not answer "Thursday at 4 PM?", and "3 PM works" must not answer "Tuesday at 3 PM?".
        if (day && !time) {
          const approvedAtATime = !o.anyTime && slots.some((s) => dayTokens(s).includes(day) && timeTokens(s).length > 0);
          const offeredAtATime = ctx.incoming.split(/(?<=[.!?])\s+|\n+|\s+or\s+/i).some((s) => dayTokens(s).includes(day) && timeTokens(s).length > 0);
          if (approvedAtATime || offeredAtATime) return { ok: false, problem: 'The reply agrees to a day without the time that goes with it.' };
        }
        if (time && !day && okDays.size > 0 && dayTokens(ctx.incoming).length > 0) return { ok: false, problem: 'The reply agrees to a time without the day that goes with it.' };
        // When the student approved a dated day ("Monday, July 26") and that day is what is taken, say the date too: it leaves no doubt which Monday.
        const dated = !time && day && !/\s+or\s+|\s+and\s+|[;/]/i.test(o.label) && dayTokens(o.label).includes(day) && dayTokens(o.label).length > 1 && timeTokens(o.label).length === 0;
        out.push(`${dated ? o.label : slotPhrase(days, times)} works for ${first}.`);
        break;
      }
      case 'name': {
        const name = fact('full_name');
        if (!name) return { ok: false, problem: "The reply gives the student's name, which is not approved for this job." };
        out.push(`${cap(ctx.student.possessive)} name is ${name.value}.`);
        break;
      }
      case 'facts': {
        const facts = part.keys.map(fact);
        if (facts.some((f) => !f) || new Set(part.keys).size !== part.keys.length) return { ok: false, problem: 'The reply gives a fact that is not approved for this job.' };
        out.push(ctx.channel === 'email' ? `It's ${facts.map((f) => f!.value).join(', ')}.` : facts.map((f) => `${f!.label}: ${f!.value}.`).join(' '));
        break;
      }
      case 'confirm': {
        const o = option(part.option);
        if (!o) return { ok: false, problem: 'The reply confirms something the student did not approve.' };
        const own = [...o.match, o.label].find((p) => p.trim().toLowerCase() === part.phrase.trim().toLowerCase());
        if (!own) return { ok: false, problem: 'The reply confirms something in words that are not the approved option.' };
        out.push(`Thank you for confirming ${confirmPhrase(o, own)}.`);
        break;
      }
      case 'counter': {
        const o = option(part.option);
        if (!o) return { ok: false, problem: 'The reply proposes something the student did not approve.' };
        out.push(`Would ${lowerFirst(o.label)} work instead?`);
        break;
      }
      case 'thanks':
        out.push('Thank you.');
        break;
      case 'left_out':
        // Only on a roommate link page, and only on its own.
        if (ctx.channel !== 'link' || parts.length !== 1) return { ok: false, problem: 'That line is only for a roommate link page.' };
        out.push(`${first} doesn't choose roommates by who people are or where they come from, so I've left that part out and kept no note of it.`);
        break;
    }
  }
  if (ctx.channel === 'email') out.push(disclosure(ctx.student));
  return { ok: true, body: out.join(' ') };
}
