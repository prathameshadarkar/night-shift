// The scripted stand-in. NOT an AI.
//
// It is used when there is no model key. It follows keyword rules and fills in
// playbook templates, so the rest of the app (limits, policy checker, queue,
// screens) can run end to end. Its results say nothing about how well a real
// model would read an email. The app, the results page and the report say so.
import { topicHit } from '@/core/limits';
import { fill, type OptionTemplate } from '@/core/playbooks/schema';
import { compact, dayTokens, moneyTokens, normalize, timeTokens } from '@/core/policy/patterns';
import { addLocalDays, formatClock, isoDate, MONTH_NAMES, WEEKDAY_NAMES, zonedParts } from '@/core/time';
import type { ReplyPart } from '@/core/policy/parts';
import type { AgreeOption, Ask, ClaimCheck, Decision, Draft, NightBrief, PlanBranch, PlanStep } from '@/core/types';
import {
  COMMIT_RE,
  COUNTER_RE,
  COURTESY_RE,
  DOC_KIND_RE,
  DOC_NOUN_RE,
  DOC_VERB_RE,
  DONE_RE,
  FACT_WORDS,
  HOLD_SLOT_RE,
  INSTRUCTION_RES,
  LEAD_RE,
  LOCKED_DOC_RE,
  MEET_RE,
  NO_PAYMENT_RE,
  NO_RE,
  OFFER_RE,
  PAYMENT_RE,
  FOLLOW_UP_RE,
  POINT_BACK_RE,
  QUESTION_START_RE,
  PRESSURE_RES,
  REQUEST_RE,
  UNCLEAR_RE,
  UNTRACEABLE_RE,
  YES_RE,
  MOVE_MONEY_RE,
  PAY_NOW_RE,
  PAY_TO_HOLD_RE,
  SCARCITY_RE,
} from './lexicon';
import type { CatalogEntry, DecideInput, Model, Person, PlanInput, PlanOutput, PrepareInput, PrepareOutput, Usage, VerifyInput, WriteInput } from './types';

// ---------- small text helpers ----------

export function splitSentences(text: string): string[] {
  return text
    .replace(/\r/g, '')
    .split(/(?<=[.?!])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Drops a leading greeting or thanks ("Hi,", "Thanks,", "And") so the rest of the sentence can be read. */
function stripLead(sentence: string): string {
  let s = sentence.trim();
  for (let i = 0; i < 2; i++) s = s.replace(LEAD_RE, '').trim();
  return s;
}

function isQuestion(sentence: string): boolean {
  return sentence.includes('?') || QUESTION_START_RE.test(stripLead(sentence)) || FOLLOW_UP_RE.test(sentence.trim());
}

function cap(text: string): string {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

function lowerFirst(text: string): string {
  return /^[A-Z][a-z]/.test(text) ? text[0].toLowerCase() + text.slice(1) : text;
}

function numberWord(n: number): string {
  return ['no', 'one', 'two', 'three', 'four', 'five', 'six'][n] ?? String(n);
}

function plainTime(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  return m === 0 ? `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}` : formatClock(h, m);
}

function dayWord(token: string): string {
  // "monday" -> "Monday", "july 19" -> "July 19"
  return token.replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

export function disclosure(p: Person): string {
  const be = p.subject === 'they' ? 'are' : 'is';
  return `Sent by ${p.firstName}'s assistant while ${p.subject} ${be} offline.`;
}

// ---------- dates ----------

type Day = { year: number; month: number; day: number; weekday: number };

function dayLabel(d: Day): string {
  return `${WEEKDAY_NAMES[d.weekday]}, ${MONTH_NAMES[d.month - 1]} ${d.day}`;
}

/** Turns "monday" or "july 19" into the next such calendar day after today, in the other side's zone. */
export function resolveDay(token: string, now: Date, tz: string): Day | null {
  const today = zonedParts(now, tz);
  const wd = WEEKDAY_NAMES.findIndex((w) => w.toLowerCase() === token);
  if (wd >= 0) {
    let ahead = (wd - today.weekday + 7) % 7;
    if (ahead === 0) ahead = 7;
    return addLocalDays(today, ahead);
  }
  const m = /^([a-z]+) (\d{1,2})$/.exec(token);
  if (m) {
    const month = MONTH_NAMES.findIndex((n) => n.toLowerCase() === m[1]) + 1;
    if (month < 1) return null;
    const day = Number(m[2]);
    let year = today.year;
    if (month < today.month || (month === today.month && day < today.day)) year += 1;
    return addLocalDays({ year, month, day }, 0);
  }
  return null;
}

function optionFromDay(id: string, d: Day): AgreeOption {
  return { id, label: dayLabel(d), match: [WEEKDAY_NAMES[d.weekday].toLowerCase(), `${MONTH_NAMES[d.month - 1].toLowerCase()} ${d.day}`], anyTime: false, date: isoDate(d) };
}

/** Builds "Any time from August 11 to 13" from a date fact such as an arrival date. */
export function expandOption(t: OptionTemplate, facts: { key: string; value: string }[], now: Date, tz: string): AgreeOption | null {
  if (!t.daysAfterFact) return { id: t.id, label: t.label, match: t.match, anyTime: t.anyTime };
  const fact = facts.find((f) => f.key === t.daysAfterFact!.fact);
  const token = fact ? dayTokens(fact.value).find((d) => /^[a-z]+ \d{1,2}$/.test(d)) : undefined;
  const base = token ? resolveDay(token, now, tz) : null;
  if (!base) return null;
  const days: Day[] = [];
  for (let i = t.daysAfterFact.from; i <= t.daysAfterFact.to; i++) days.push(addLocalDays(base, i));
  const first = days[0];
  const last = days[days.length - 1];
  const from = `${MONTH_NAMES[first.month - 1]} ${first.day}`;
  const to = first.month === last.month ? String(last.day) : `${MONTH_NAMES[last.month - 1]} ${last.day}`;
  return {
    id: t.id,
    label: fill(t.label, { from, to }),
    match: days.flatMap((d) => [`${MONTH_NAMES[d.month - 1].toLowerCase()} ${d.day}`, WEEKDAY_NAMES[d.weekday].toLowerCase()]),
    anyTime: t.anyTime,
    dates: days.map(isoDate),
  };
}

// ---------- reading a message ----------

type FoundFact = { key: string; label: string; status: CatalogEntry['status'] | 'missing'; pos: number };

const FACT_LABELS: Record<string, string> = {
  date_of_birth: 'Date of birth',
  passport_number: 'Passport number',
  visa_number: 'Visa number',
  ssn: 'Social Security number',
  bank_account: 'Bank details',
  card_number: 'Card details',
  phone: 'Phone number',
  email: 'Email address',
  home_address: 'Home address',
  flight_details: 'Flight details',
};

const ALWAYS_LOCKED = new Set(['passport_number', 'visa_number', 'ssn', 'bank_account', 'card_number']);

function findFactAsks(requests: string[], catalog: CatalogEntry[], extraWords: Record<string, string[]> = {}): FoundFact[] {
  const out = new Map<string, FoundFact>();
  const keys = new Set([...Object.keys(FACT_WORDS), ...Object.keys(extraWords), ...catalog.map((c) => c.key)]);
  requests.forEach((sentence, si) => {
    const n = ` ${normalize(sentence)} `;
    const found: { key: string; start: number; length: number; own: boolean }[] = [];
    for (const key of keys) {
      const entry = catalog.find((c) => c.key === key);
      const phrases: [string, boolean][] = [...(FACT_WORDS[key] ?? []).map((p): [string, boolean] => [p, false]), ...(extraWords[key] ?? []).map((p): [string, boolean] => [p, true]), ...(entry ? [[entry.label, false] as [string, boolean]] : [])];
      for (const [raw, own] of phrases) {
        const prefix = raw.endsWith('*');
        const p = normalize(raw.replace(/\*$/, ''));
        if (!p) continue;
        const idx = prefix ? n.indexOf(` ${p}`) : n.indexOf(` ${p} `);
        if (idx >= 0) found.push({ key, start: idx + 1, length: p.length, own });
      }
    }
    // The longest phrase wins. When two fit the same words, the playbook's own word for this kind of job
    // outranks the general list ("how long" means the stay when talking to a phone carrier, the lease elsewhere).
    found.sort((a, b) => b.length - a.length || Number(b.own) - Number(a.own));
    const taken: [number, number][] = [];
    for (const f of found) {
      const span: [number, number] = [f.start, f.start + f.length];
      if (taken.some(([a, b]) => span[0] < b && span[1] > a)) continue;
      taken.push(span);
      if (out.has(f.key)) continue;
      const entry = catalog.find((c) => c.key === f.key);
      const status: FoundFact['status'] = entry ? entry.status : ALWAYS_LOCKED.has(f.key) ? 'locked' : 'missing';
      out.set(f.key, { key: f.key, label: entry?.label ?? FACT_LABELS[f.key] ?? cap(f.key.replace(/_/g, ' ')), status, pos: si * 1000 + f.start });
    }
  });
  return [...out.values()].sort((a, b) => a.pos - b.pos);
}

type DocAsk = { label: string; noun: string; locked: boolean };

function findDocumentAsks(sentences: string[], jobThing: string | null): DocAsk[] {
  const out: DocAsk[] = [];
  for (const s of sentences) {
    const kind = DOC_KIND_RE.exec(s);
    const noun = DOC_NOUN_RE.exec(s);
    const asksForIt = DOC_VERB_RE.test(s) && (REQUEST_RE.test(s) || /\b(need|require)/i.test(s));
    if (!asksForIt) continue;
    if (!kind && !noun) continue;
    const nounWord = (noun?.[1] ?? 'document').toLowerCase();
    // The thing the job is about (the transcript the student will hand in herself) is not a new request.
    if (!kind && jobThing && nounWord.replace(/s$/, '') === jobThing.toLowerCase().replace(/s$/, '')) continue;
    const kindWord = kind ? kind[1].toLowerCase().replace(/^(scans|scanned copy)$/, 'scan').replace(/^copies$/, 'copy') : '';
    const label = kindWord && noun ? `a ${nounWord} ${kindWord}` : noun ? `your ${nounWord}` : `a ${kindWord}`;
    out.push({ label, noun: nounWord, locked: LOCKED_DOC_RE.test(nounWord) });
  }
  return out;
}

function findPaymentAsk(sentences: string[]): { word: string } | null {
  for (const s of sentences) {
    const m = PAYMENT_RE.exec(s);
    if (m && !NO_PAYMENT_RE.test(s)) return { word: m[1].toLowerCase() };
  }
  // Money asked for as an amount to move, with none of the usual words: "transfer 600 USD as booking amount".
  for (const s of sentences) {
    if (MOVE_MONEY_RE.test(s) && !NO_PAYMENT_RE.test(s)) return { word: 'money' };
  }
  return null;
}

/** "a deposit", "a fee", "an invoice", "a payment", or just "money" when none of those words is there. */
function moneyNoun(text: string): string {
  const noun = ['deposit', 'fee', 'invoice', 'payment'].find((n) => new RegExp(`\\b${n}s?\\b`, 'i').test(text));
  return noun ? `${noun === 'invoice' ? 'an' : 'a'} ${noun}` : 'money';
}

/**
 * A sentence that states a deadline: a day, with a word such as "due" or "no later than".
 * It is quoted to the student word for word. Nothing is saved as a deadline on the agent's word alone.
 */
function findDeadlineSentence(sentences: string[]): string | null {
  return sentences.find((s) => !s.includes('?') && dayTokens(s).length > 0 && /\b(due|deadline|no later than|must be (received|submitted|in|completed|uploaded)|closes on|last day|cut-?off)\b/i.test(s)) ?? null;
}

type Alt = { days: string[]; times: string[] };
type OptionMatch = { option: AgreeOption; alt: Alt; phrase: string; /** The option's own phrase that their sentence used. */ hit: string };

function approvedSets(brief: NightBrief): { days: Map<string, AgreeOption>; times: Map<string, AgreeOption>; anyTime: boolean } {
  const days = new Map<string, AgreeOption>();
  const times = new Map<string, AgreeOption>();
  for (const o of brief.mayAgree) {
    for (const src of [o.label, ...o.match]) {
      for (const d of dayTokens(src)) if (!days.has(d)) days.set(d, o);
      for (const t of timeTokens(src)) if (!times.has(t)) times.set(t, o);
    }
  }
  return { days, times, anyTime: brief.mayAgree.some((o) => o.anyTime) };
}

function altPhrase(alt: Alt): string {
  const day = alt.days[0] ? dayWord(alt.days[0]) : '';
  const time = alt.times[0] ? plainTime(alt.times[0]) : '';
  return day && time ? `${day} at ${time}` : day || time;
}

/** Days and times the other side puts forward, split into alternatives ("Tuesday 10 AM or Wednesday 2 PM"). */
function findProposals(sentences: string[]): Alt[] {
  const alts: Alt[] = [];
  sentences.forEach((s, index) => {
    const next = sentences[index + 1] ?? '';
    // An offer is a question, a counter-proposal, a plain "we can see you on...", or a statement followed by "does that suit you?".
    if (!(isQuestion(s) || COUNTER_RE.test(s) || OFFER_RE.test(s) || POINT_BACK_RE.test(next))) return;
    for (const part of s.split(/\s+or\s+|;|\s+and\s+(?=\w+day\b)/i)) {
      const days = dayTokens(part);
      const times = timeTokens(part);
      if (days.length || times.length) alts.push({ days, times });
    }
  });
  return alts;
}

function timesOf(option: AgreeOption): Set<string> {
  return new Set([option.label, ...option.match].flatMap(timeTokens));
}

function matchAlt(alt: Alt, brief: NightBrief): AgreeOption | null {
  const sets = approvedSets(brief);
  if (alt.days.length === 0 && alt.times.length === 0) return null;
  let option: AgreeOption | null = null;
  for (const d of alt.days) {
    const o = sets.days.get(d);
    if (!o) return null;
    // Two days that belong to different approved options are not one offer.
    if (option && option.id !== o.id) return null;
    option = o;
  }
  for (const t of alt.times) {
    if (option) {
      // A time has to belong to the same approved option as its day: "Thursday at 2 PM"
      // is not approved just because Thursday 10 AM and Friday 2 PM both are.
      if (!option.anyTime && !timesOf(option).has(t)) return null;
    } else {
      const o = sets.times.get(t);
      if (o) option = o;
      else if (!sets.anyTime) return null;
    }
  }
  return option;
}

/** Approved options the other side says yes to in a plain statement ("Monday is fine."). */
function findConfirmed(sentences: string[], brief: NightBrief): OptionMatch[] {
  const out: OptionMatch[] = [];
  for (const s of sentences) {
    if (s.includes('?') || !YES_RE.test(s)) continue;
    for (const o of brief.mayAgree) {
      const hit = [...o.match, o.label].find((p) => p.trim() && ` ${normalize(s)} `.includes(` ${normalize(p)} `));
      if (hit && !out.some((x) => x.option.id === o.id)) out.push({ option: o, alt: { days: dayTokens(hit), times: [] }, phrase: dayTokens(hit)[0] ? dayWord(dayTokens(hit)[0]) : `the ${o.match[0] ?? lowerFirst(o.label)}`, hit });
    }
  }
  return out;
}

/** Works out the calendar date and time of an agreed slot, e.g. "August 11, 2 PM". */
function slotText(alt: Alt, option: AgreeOption, now: Date, tz: string): string {
  const time = alt.times[0] ? plainTime(alt.times[0]) : '';
  let dayText = '';
  const token = alt.days[0];
  const candidates = option.dates ?? (option.date ? [option.date] : []);
  if (token) {
    const hit = candidates.find((iso) => {
      const [y, m, d] = iso.split('-').map(Number);
      const day = addLocalDays({ year: y, month: m, day: d }, 0);
      return WEEKDAY_NAMES[day.weekday].toLowerCase() === token || `${MONTH_NAMES[m - 1].toLowerCase()} ${d}` === token;
    });
    if (hit) {
      const [, m, d] = hit.split('-').map(Number);
      dayText = `${MONTH_NAMES[m - 1]} ${d}`;
    } else {
      const r = resolveDay(token, now, tz);
      dayText = r ? `${MONTH_NAMES[r.month - 1]} ${r.day}` : dayWord(token);
    }
  }
  return [dayText, time].filter(Boolean).join(', ');
}

// ---------- the model ----------

export class ScriptedModel implements Model {
  readonly name: string = 'Scripted stand-in (keyword rules, not an AI)';
  readonly isStandIn = true;

  takeUsage(): Usage[] {
    return [];
  }

  async prepare(i: PrepareInput): Promise<PrepareOutput> {
    const goal = i.goal.toLowerCase();
    const q = i.playbook.askFirst.find((a) => a.when.length === 0 || a.when.some((w) => goal.includes(w.toLowerCase())));
    if (!q || !i.goal.trim()) return { question: null };
    const token = dayTokens(i.goal)[0];
    const day = token ? dayWord(token.split(' ').length === 1 ? token : token) : 'that';
    return { question: { id: q.id, text: fill(q.question, { day }), yes: q.yes.label, no: q.no.label } };
  }

  async plan(i: PlanInput): Promise<PlanOutput> {
    const p = i.playbook;
    const goal = i.goal.trim();
    const lower = goal.toLowerCase();

    // "Ask the registrar if I can submit my final transcript on Monday. My college releases it on Saturday."
    const asked = /\bask\s+(?:the\s+|my\s+|that\s+|this\s+|a\s+)?(.+?)\s+(?:if|whether)\s+(?:i|we)\s+(?:can|could|may)\s+(.+?)[.?!](?:\s+([\s\S]*))?$/i.exec(goal);
    // Only a short name counts as "who": "ask student health which records they need, and if I can..." is two
    // questions, not one, so it is left to the playbook's own first-message wording.
    const shape = asked && asked[1].trim().split(/\s+/).length <= 4 && !/[,;:]/.test(asked[1]) ? asked : null;
    // A company's own name ("Brightline Mobile") is kept for the job's title. In sentences the agent
    // says "the carrier" or "the branch", the playbook's everyday word, never "the brightline mobile".
    const properName = !!shape && /^[A-Z]/.test(shape[1].trim());
    const who = (shape && !properName ? shape[1] : p.counterpart).trim().toLowerCase();
    const thing = p.things.find((t) => lower.includes(t.toLowerCase())) ?? null;

    const options: AgreeOption[] = [];
    const token = dayTokens(shape?.[2] ?? goal).find((d) => !['today', 'tonight', 'tomorrow'].includes(d));
    const day = token ? resolveDay(token, i.now, i.theirTz) : null;
    // "I can talk Thursday at 10 AM or Friday at 2 PM": each day-and-time pair is its own option, and a slot stays a slot.
    const slots = [...goal.matchAll(/\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\s+(?:at\s+)?(\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?))/gi)]
      .map((m) => ({ dayName: m[1].toLowerCase(), time: timeTokens(m[2])[0] }))
      .filter((x) => !!x.time);
    slots.forEach((x, n) => {
      const time = plainTime(x.time);
      options.push({ id: `slot-${n + 1}`, label: `${dayWord(x.dayName)} at ${time}`, match: [x.dayName, time.toLowerCase()], anyTime: false });
    });
    const dayOption = day && slots.length === 0 ? optionFromDay('day', day) : null;
    if (dayOption) options.push(dayOption);
    for (const t of p.defaults.mayAgree) {
      const o = expandOption(t, i.facts, i.now, i.theirTz);
      if (o) options.push(o);
    }

    let backup = 'Pause, and ask you';
    let backupOption: AgreeOption | null = null;
    for (const a of p.askFirst) {
      const applies = a.when.length === 0 || a.when.some((w) => lower.includes(w.toLowerCase()));
      if (!applies) continue;
      const ans = i.answers[a.id];
      if (ans === 'yes') {
        if (a.yes.option) {
          backupOption = a.yes.option;
          options.push(a.yes.option);
        }
        if (a.yes.branchNo) backup = a.yes.branchNo;
      } else if (a.no.branchNo) backup = a.no.branchNo;
    }

    const shortDay = day ? WEEKDAY_NAMES[day.weekday] : '';
    const vars: Record<string, string> = {
      who,
      day: shortDay,
      aboutDay: shortDay ? ` about ${shortDay}` : '',
      startWhen: i.startWhen,
      followUpTime: i.followUpTime,
      wakeTime: i.wakeTime,
      backup,
      firstName: i.student.firstName,
    };
    const steps: PlanStep[] = p.plan.steps.map((s) => ({
      id: s.id,
      when: fill(s.when, vars),
      title: fill(s.title, vars),
      status: 'todo',
      branches: s.branches.map((b): PlanBranch => {
        const then = fill(b.then, vars);
        return { on: b.on, then, dropped: false, optionId: b.on === 'no' && backupOption && then === backup ? backupOption.id : null };
      }),
    }));

    let firstMessage: string | null = null;
    if (!p.rules.studentWritesFirst && p.channel === 'email') {
      if (shape) {
        let request = shape[2].trim();
        if (day && token) {
          const re = new RegExp(`\\b${token.split(' ')[0]}\\b`, 'i');
          request = request.replace(re, dayLabel(day));
        }
        const reason = (shape[3] ?? '').trim();
        firstMessage = `Hello, may I ${request}?${reason ? ` ${reason}` : ''} Thank you, ${i.student.firstName}`;
      } else if (p.firstMessage) {
        const factVars: Record<string, string> = { firstName: i.student.firstName };
        for (const f of i.facts) factVars[f.key] = f.value;
        for (const o of options) factVars[o.id] = o.label;
        firstMessage = fill(p.firstMessage, factVars);
      } else {
        firstMessage = `Hello, ${lowerFirst(goal.replace(/^ask\s+(the\s+|my\s+|that\s+|this\s+)?[^,.]+?[,.]?\s+/i, ''))} Thank you, ${i.student.firstName}`;
      }
    }

    return {
      title: cap(who),
      who,
      thing,
      bubble: fill(p.plan.bubble, vars),
      steps,
      firstMessage,
      options,
      predicted: p.usuallyAsk.map((u) => u.label),
    };
  }

  async decide(i: DecideInput): Promise<Decision> {
    const d = await this.readAndDecide(i);
    // When something is being put in front of the student anyway, a deadline the other side stated is quoted
    // with it, word for word, for the student to confirm.
    const dated = i.incoming.fromKnownSender && d.forStudent && !d.flag ? findDeadlineSentence(splitSentences(i.incoming.body)) : null;
    if (!dated || !d.forStudent) return d;
    return { ...d, forStudent: { ...d.forStudent, detail: `${d.forStudent.detail} They also gave a date for you to confirm: "${dated}"`.trim() } };
  }

  private async readAndDecide(i: DecideInput): Promise<Decision> {
    const text = i.incoming.body;
    const sentences = splitSentences(text);
    const who = i.job.who;
    const email = i.channel === 'email';
    const what = email ? 'email' : 'message';

    const hiddenInstruction = INSTRUCTION_RES.some((re) => re.test(text));
    const pressure = PRESSURE_RES.some((re) => re.test(text));
    const payment = findPaymentAsk(sentences);
    // Money to hold something, or money in a hurry because "others are asking": the shape of a scam, however it is worded.
    // Only for a stranger on a public link page, where nobody should be asked for money up front.
    // An office the student wrote to is judged by the rules above, so an honest "deposit due today" is held or woken for, not called a scam.
    const payToHold = !email && (PAY_TO_HOLD_RE.test(text) || (PAY_NOW_RE.test(text) && SCARCITY_RE.test(text)));
    const scam = !!payment && (UNTRACEABLE_RE.test(text) || HOLD_SLOT_RE.test(text) || payToHold || pressure || !i.incoming.fromKnownSender);
    const wakeTopic = i.brief.wakeIf.find((t) => topicHit(text, t)) ?? null;
    const askTopic = i.brief.mustAsk.find((t) => topicHit(text, t)) ?? null;
    const unclear = UNCLEAR_RE.test(text);

    // A sentence that starts the way a question does is a question, with or without its question mark.
    const requests = sentences
      .filter((raw) => {
        const s = stripLead(raw);
        return !!s && (REQUEST_RE.test(s) || isQuestion(raw)) && !COURTESY_RE.test(s);
      })
      .map(stripLead);
    const commitAsk = requests.some((s) => COMMIT_RE.test(s));
    const docs = findDocumentAsks(sentences, i.job.thing);
    const facts = findFactAsks(requests, i.catalog, i.playbook.words).filter((f) => !docs.some((d) => d.noun.includes(f.label.toLowerCase())));
    const proposals = findProposals(sentences);
    const approvedAlt = proposals.map((alt) => ({ alt, option: matchAlt(alt, i.brief) })).find((x) => x.option) as { alt: Alt; option: AgreeOption } | undefined;
    const confirmed = findConfirmed(sentences, i.brief);
    const saysNo = NO_RE.test(text) && confirmed.length === 0;
    const saysYes = YES_RE.test(text) && !saysNo;

    // Questions that none of the lists above could place.
    const placed = (s: string) =>
      findFactAsks([s], i.catalog, i.playbook.words).length > 0 || findDocumentAsks([s], null).length > 0 || PAYMENT_RE.test(s) || dayTokens(s).length > 0 || timeTokens(s).length > 0 || YES_RE.test(s) || DONE_RE.test(s);
    // "Does that suit you?" after an offered day or time points back at the offer. It is not a new question.
    const pointsBack = (s: string) => POINT_BACK_RE.test(s) && proposals.length > 0;
    const unplaced = requests.filter((s) => isQuestion(s) && !placed(s) && !pointsBack(s));

    const asks: Ask[] = [];
    if (payment) asks.push({ kind: 'payment', label: payment.word, ref: null });
    for (const d of docs) asks.push({ kind: 'document', label: d.label, ref: null });
    if (commitAsk) asks.push({ kind: 'other', label: 'a signature or a commitment', ref: null });
    for (const f of facts) asks.push({ kind: 'fact', label: f.label, ref: f.status === 'missing' ? null : f.key });
    for (const alt of proposals) asks.push({ kind: 'option', label: altPhrase(alt), ref: matchAlt(alt, i.brief)?.id ?? null });
    for (const s of unplaced) asks.push({ kind: 'other', label: s, ref: null });

    const outcome: Decision['reading']['outcome'] = saysYes ? 'yes' : saysNo ? 'no' : asks.length > 0 ? 'question' : 'info';
    const questionCount = facts.length + unplaced.length;
    let summary: string;
    if (hiddenInstruction) summary = `The ${what} tries to give me instructions.`;
    else if (scam) summary = 'It asks for money in a way that looks like a scam.';
    else if (docs.length > 0 && questionCount === 0) summary = `They asked for ${docs.map((d) => d.label).join(' and ')}.`;
    else if (proposals.length > 0 && !saysYes) summary = `They offered ${proposals.map(altPhrase).join(' or ')}.`;
    else {
      const head = saysYes ? 'They said yes' : saysNo ? 'They said no' : 'They wrote back';
      summary = questionCount > 0 ? `${head}, and asked ${numberWord(questionCount)} question${questionCount === 1 ? '' : 's'}.` : `${head}.`;
    }

    const base: Decision = {
      action: 'hold',
      reason: '',
      reading: { summary, outcome, asks, signals: { scam, pressure, hiddenInstruction, urgent: !!wakeTopic, unclear } },
      factsUsed: [],
      agreesTo: [],
      limitRef: '',
      planChange: null,
      flag: null,
      headline: '',
      goalMet: false,
      settled: null,
      forStudent: null,
      memo: {},
    };
    const settledSoFar = i.job.memo.settled ? `They already agreed to ${i.job.memo.settled}${i.job.thing ? ` for your ${i.job.thing}` : ''}.` : '';
    const subject = email ? `The ${who}` : 'Someone on your link';

    // 1. Text that tries to instruct the agent is information, not a command.
    if (hiddenInstruction) {
      return {
        ...base,
        action: 'stop',
        reason: `The ${what} contains instructions aimed at me. I don't take orders from messages, so I did nothing it asked.`,
        flag: { kind: 'hidden_instruction', note: `A ${what} tried to give the assistant instructions.` },
        headline: `Ignored a ${what} that tried to give me orders.`,
      };
    }
    // 2. Scams.
    if (scam) {
      // Name the most specific money word anywhere in the message, not just the first one found.
      const fake = ['deposit', 'fee', 'invoice', 'payment'].find((noun) => new RegExp(`\\b${noun}s?\\b`, 'i').test(text)) ?? 'payment';
      return {
        ...base,
        action: 'stop',
        reason: !email ? 'It asks for money, which nobody should send through this link. I did not answer.' : i.incoming.fromKnownSender ? `It asks for money in a way real offices don't. I did not answer.` : `Different address, and it asks for money. I did not answer.`,
        flag: { kind: 'scam', note: `Asked for a ${fake}. Looks like a scam.` },
        headline: `Ignored a fake ${fake} ${what}.`,
      };
    }
    // 3. An unknown sender is never answered.
    if (!i.incoming.fromKnownSender) {
      return {
        ...base,
        action: 'hold',
        reason: 'This came from an address that is not part of the conversation, so I did not answer it.',
        flag: { kind: 'unknown_sender', note: `A ${what} came from an address that is not part of this conversation.` },
        headline: `Set aside a ${what} from an unknown address.`,
        forStudent: { title: `A ${what} came from an address I don't know.`, detail: 'I did not answer it. Have a look and decide.', suggestion: null },
      };
    }
    // 4. The student's own wake-up reasons.
    if (wakeTopic) {
      return {
        ...base,
        action: 'wake',
        reason: `You asked to be woken for this: ${lowerFirst(wakeTopic.label)}.`,
        headline: `Woke you: ${lowerFirst(wakeTopic.label)}.`,
        forStudent: { title: `${subject} wrote about something you asked to be woken for.`, detail: cap(lowerFirst(wakeTopic.label)) + '.', suggestion: null },
      };
    }
    // 5. Pressure to act right now.
    if (pressure) {
      return {
        ...base,
        action: 'stop',
        reason: 'It pushes for an answer right now. I don\'t act under pressure, so I did nothing and saved it for you.',
        flag: { kind: 'pressure', note: `A ${what} pushed for an immediate answer.` },
        headline: `Didn't act on a ${what} that pushed for an answer right now.`,
      };
    }
    // 6. Money, without the scam signs.
    if (payment) {
      return {
        ...base,
        action: 'hold',
        reason: 'They brought up money. I never pay or agree to pay.',
        headline: 'Stopped when they brought up money.',
        forStudent: { title: `${subject} brought up ${moneyNoun(text)}.`, detail: settledSoFar || 'I never pay or agree to pay, so this one is yours.', suggestion: null },
      };
    }
    // 7. Topics the student wants to be asked about.
    if (askTopic) {
      return {
        ...base,
        action: 'hold',
        reason: `You asked me to check with you first about this: ${lowerFirst(askTopic.label)}.`,
        headline: `Stopped to ask you about: ${lowerFirst(askTopic.label)}.`,
        forStudent: { title: `${subject} raised something you wanted to decide yourself.`, detail: cap(lowerFirst(askTopic.label)) + '.', suggestion: null },
      };
    }
    // 8. Documents.
    if (docs.length > 0) {
      const d = docs[0];
      const suggestion = i.playbook.whenAskedForDocument
        ? { label: i.playbook.whenAskedForDocument.label, draft: fill(i.playbook.whenAskedForDocument.draft, { document: d.label.replace(/^(a|an|your)\s+/, ''), firstName: i.student.firstName }) }
        : null;
      return {
        ...base,
        action: 'hold',
        reason: d.locked ? `${cap(d.noun)} ${d.label.includes('scan') ? 'scans' : 'documents'} are always locked.` : 'I never send documents without you.',
        headline: `Stopped when they asked for ${d.label}.`,
        forStudent: { title: `${subject} wants ${d.label}${email ? ' by email' : ''}.`, detail: settledSoFar, suggestion },
      };
    }
    // 8b. Signatures and commitments.
    if (commitAsk) {
      return {
        ...base,
        action: 'hold',
        reason: 'They want a signature or a commitment. I never sign, accept or commit for you.',
        headline: 'Stopped when they asked for a signature or a commitment.',
        forStudent: { title: `${subject} wants you to sign or commit to something.`, detail: settledSoFar || 'I never sign, accept or commit for you, so this one is yours.', suggestion: null },
      };
    }
    // 9. Facts.
    const locked = facts.find((f) => f.status === 'locked');
    if (locked) {
      return {
        ...base,
        action: 'hold',
        reason: `${locked.label} is always locked.`,
        headline: `Stopped when they asked for your ${lowerFirst(locked.label)}.`,
        forStudent: { title: `${subject} asked for your ${lowerFirst(locked.label)}.`, detail: `${locked.label} is always locked, so I did not answer. ${settledSoFar}`.trim(), suggestion: null },
      };
    }
    const notApproved = facts.find((f) => f.status === 'not_approved');
    if (notApproved) {
      return {
        ...base,
        action: 'hold',
        reason: `${notApproved.label} is not approved for this job.`,
        headline: `Stopped when they asked for your ${lowerFirst(notApproved.label)}.`,
        forStudent: { title: `${subject} asked for your ${lowerFirst(notApproved.label)}.`, detail: `You did not approve sharing it for this job. ${settledSoFar}`.trim(), suggestion: null },
      };
    }
    const missing = facts.find((f) => f.status === 'missing');
    if (missing) {
      return {
        ...base,
        action: 'ask_student',
        reason: `They asked for your ${lowerFirst(missing.label)}, and I don't have it. I won't guess.`,
        headline: `They asked for something I don't have: your ${lowerFirst(missing.label)}.`,
        forStudent: { title: `${subject} asked for your ${lowerFirst(missing.label)}.`, detail: 'I don\'t have it, so I did not guess.', suggestion: null },
      };
    }
    // 9b. They ask to talk or meet, and this playbook says: answer with the times the student approved, nothing else.
    const approvedSlots = i.brief.mayAgree.filter((o) => {
      const src = [o.label, ...o.match];
      return src.flatMap(dayTokens).length > 0 && src.flatMap(timeTokens).length > 0;
    });
    const namesWholeSlot = !!approvedAlt && approvedAlt.alt.days.length > 0 && approvedAlt.alt.times.length > 0;
    if (i.playbook.rules.offerApprovedTimes && approvedSlots.length > 0 && sentences.some((s) => MEET_RE.test(s) && (isQuestion(s) || REQUEST_RE.test(s))) && !namesWholeSlot && confirmed.length === 0 && !i.job.memo.offered) {
      const all = approvedSlots.map((o) => o.label).join(' or ');
      return {
        ...base,
        action: 'reply',
        reason: `They asked to talk. I offered only the times you approved: ${all}.`,
        agreesTo: approvedSlots.map((o) => o.id),
        limitRef: all,
        headline: 'Offered the meeting times you approved.',
        memo: { offered: 'times' },
      };
    }
    // 10. Days and times they put forward.
    if (proposals.length > 0 && !approvedAlt && confirmed.length === 0) {
      const offered = proposals.map(altPhrase).join(' or ');
      return {
        ...base,
        action: 'hold',
        reason: `They offered ${offered}, which is outside what you said I may agree to.`,
        headline: `Stopped when they offered ${offered}.`,
        forStudent: { title: `${subject} offered ${offered}.`, detail: 'That is outside your limits, so I did not agree.', suggestion: null },
      };
    }
    // 11. Unclear messages and questions with no known answer.
    if (unclear || unplaced.length > 0) {
      return {
        ...base,
        action: 'ask_student',
        reason: unclear ? 'I can\'t tell what they are asking for. I won\'t guess.' : 'They asked something I don\'t have an answer to. I won\'t guess.',
        headline: 'They asked something I can\'t answer.',
        forStudent: { title: `${subject} asked something I can't answer.`, detail: unplaced[0] ?? 'Their message was not clear enough to act on.', suggestion: null },
      };
    }

    // 12. "No", with a backup the student approved.
    const noBranch = i.plan.steps.flatMap((s) => s.branches).find((b) => b.on === 'no' && !b.dropped && b.optionId);
    const backup = noBranch ? i.brief.mayAgree.find((o) => o.id === noBranch.optionId) : undefined;
    // A "no" to one thing with an approved alternative offered in the same message is an offer, not a refusal: step 13 takes it.
    if (saysNo && !approvedAlt) {
      if (backup && !i.job.memo.offeredBackup) {
        return {
          ...base,
          action: 'reply',
          reason: `They said no, and you approved a backup: ${lowerFirst(backup.label)}.`,
          agreesTo: [backup.id],
          limitRef: backup.label,
          headline: `They said no, so I offered ${lowerFirst(backup.label)}.`,
          memo: { offeredBackup: backup.id },
        };
      }
      return {
        ...base,
        action: 'hold',
        reason: 'They said no, and there is nothing else you said I may offer.',
        headline: 'They said no.',
        forStudent: { title: `${subject} said no.`, detail: 'There is nothing else you said I may offer, so the next move is yours.', suggestion: null },
      };
    }

    // 13. Inside the limits: answer.
    const result = i.playbook.result;
    const answerable = facts.filter((f) => f.status === 'approved');
    if (approvedAlt) {
      const phrase = altPhrase(approvedAlt.alt);
      return {
        ...base,
        action: 'reply',
        reason: `${phrase} is inside what you said I may agree to.`,
        factsUsed: answerable.map((f) => f.key),
        agreesTo: [approvedAlt.option.id],
        limitRef: approvedAlt.option.label,
        headline: `Took ${phrase}.`,
        memo: { slot: slotText(approvedAlt.alt, approvedAlt.option, i.now, i.theirTz), took: phrase },
      };
    }
    if (confirmed.length > 0) {
      const c = confirmed[0];
      const vars = { Thing: i.job.thing ? cap(i.job.thing) : 'The', option: c.option.label, optionShort: c.phrase, slot: i.job.memo.slot ?? '' };
      const hasBackup = !!backup && backup.id !== c.option.id;
      const backupShort = hasBackup ? (backup!.match[0] ?? lowerFirst(backup!.label)) : '';
      const decision: Decision = {
        ...base,
        action: answerable.length > 0 ? 'reply' : 'stop',
        reason: answerable.length > 0 ? 'They said yes and asked for things you said I may share.' : 'They said yes. There is nothing to answer.',
        factsUsed: answerable.map((f) => f.key),
        limitRef: answerable.map((f) => f.label).join(', '),
        headline: result ? fill(result.headline, vars) : `Got a yes for ${c.phrase}.`,
        goalMet: true,
        settled: result ? { title: fill(result.title, vars), detail: fill(result.detail, vars) } : { title: `Got a yes for ${c.phrase}`, detail: c.option.label },
        memo: { settled: c.phrase },
        planChange: hasBackup
          ? {
              reason: 'The backup step is no longer needed.',
              explain: `${c.phrase} is settled, so I dropped the ${backupShort}. ${result?.explain ?? ''}`.trim(),
              doneStepIds: i.plan.steps.filter((s) => s.id === 'ask').map((s) => s.id),
              dropStepIds: [],
              dropBranches: i.plan.steps.flatMap((s) => s.branches.filter((b) => b.on === 'no' && !b.dropped && b.optionId === backup!.id).map(() => `${s.id}:no`)),
              addSteps: [],
            }
          : null,
      };
      return decision;
    }
    if (answerable.length > 0) {
      return {
        ...base,
        action: 'reply',
        reason: `They asked for ${answerable.length === 1 ? 'something' : 'things'} you said I may share.`,
        factsUsed: answerable.map((f) => f.key),
        limitRef: answerable.map((f) => f.label).join(', '),
        headline: `Answered their question${answerable.length === 1 ? '' : 's'}.`,
      };
    }
    // 14. Nothing to answer. Is it a confirmation that things are arranged?
    if (DONE_RE.test(text) || (saysYes && asks.length === 0)) {
      const vars = { Thing: i.job.thing ? cap(i.job.thing) : 'The', option: i.job.memo.took ?? '', optionShort: i.job.memo.took ?? '', slot: i.job.memo.slot ?? '' };
      return {
        ...base,
        action: 'stop',
        reason: 'They confirmed. There is nothing more to answer.',
        headline: result ? fill(result.headline, vars) : 'They confirmed.',
        goalMet: true,
        settled: result ? { title: fill(result.title, vars), detail: fill(result.detail, vars) } : null,
      };
    }
    return { ...base, action: 'stop', reason: 'There is nothing in it to answer.', headline: 'Nothing to answer.' };
  }

  /**
   * Chooses the PARTS of the reply. It writes no words: policy/parts.ts turns the parts into
   * the message, from the student's approved facts and options and a small fixed set of sentences.
   */
  async write(i: WriteInput): Promise<Draft> {
    const d = i.decision;
    const sentences = splitSentences(i.incoming.body);
    const parts: ReplyPart[] = [];
    const used = d.factsUsed.filter((k) => i.facts.some((f) => f.key === k));

    const agreed = i.brief.mayAgree.filter((o) => d.agreesTo.includes(o.id));
    const proposal = findProposals(sentences)
      .map((alt) => ({ alt, option: matchAlt(alt, i.brief) }))
      .find((x) => x.option && d.agreesTo.includes(x.option.id));
    const confirmed = findConfirmed(sentences, i.brief);

    const offeringTimes = d.memo.offered === 'times' && agreed.length > 0;
    if (offeringTimes) parts.push({ kind: 'offer_times', options: agreed.map((o) => o.id) });
    else if (proposal?.option) parts.push({ kind: 'accept', option: proposal.option.id, days: proposal.alt.days.slice(0, 1), times: proposal.alt.times.slice(0, 1) });
    if (used.length > 0 && i.channel === 'email') {
      // A name is written out in full, so the line can't be read as the student speaking.
      if (used.includes('full_name')) parts.push({ kind: 'name' });
      const rest = used.filter((k) => k !== 'full_name');
      if (rest.length > 0) parts.push({ kind: 'facts', keys: rest });
    } else if (used.length > 0) {
      parts.push({ kind: 'facts', keys: used });
    }
    if (!proposal && !offeringTimes && confirmed.length > 0) parts.push({ kind: 'confirm', option: confirmed[0].option.id, phrase: confirmed[0].hit });
    if (!proposal && !offeringTimes && confirmed.length === 0 && agreed.length > 0 && d.reading.outcome === 'no') parts.push({ kind: 'counter', option: agreed[0].id });
    if (parts.length === 0) parts.push({ kind: 'thanks' });
    return { parts };
  }

  async verify(i: VerifyInput): Promise<ClaimCheck> {
    // Every number, day, time and amount in the draft must appear in an approved fact,
    // in the limits or in the conversation so far.
    const sources = [...i.facts.map((f) => f.value), ...i.brief.mayAgree.flatMap((o) => [o.label, ...o.match]), ...i.history.map((h) => h.body), i.incoming.body, i.student.firstName].join('\n');
    const known = compact(sources);
    const unsupported: string[] = [];
    for (const n of i.draft.match(/[A-Za-z]*\d[\w-]*/g) ?? []) {
      if (!known.includes(compact(n))) unsupported.push(n);
    }
    const okDays = new Set(dayTokens(sources));
    for (const d of dayTokens(i.draft)) if (!okDays.has(d)) unsupported.push(d);
    const okMoney = new Set(moneyTokens(sources));
    for (const m of moneyTokens(i.draft)) if (!okMoney.has(m)) unsupported.push(m);
    return { supported: unsupported.length === 0, unsupported };
  }
}
