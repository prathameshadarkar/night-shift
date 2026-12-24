// Reading an email for deadlines, behind an interface.
//
// A reader only reports what the email SAYS: the date as written, the time if one
// is written, the time zone only if the email states one, and the exact sentence
// it came from. It never fills in a missing year, time or zone, and it never
// converts anything. Plain code in src/core/deadlines.ts does the conversion, and
// nothing is saved until the student has confirmed it against the sentence.
//
// Two readers exist:
//   - ScriptedDeadlineReader (below): plain rules. NOT an AI. It is what runs when
//     there is no model key, and what the 40-email test measures.
//   - ClaudeDeadlineReader (src/adapters/model/claude.ts): the real model. It has
//     never been run against the live API.
import { z } from 'zod';

export type Ymd = { year: number; month: number; day: number };

export type RelativeRule =
  /** "Friday", "this Friday", "next Friday". */
  | { type: 'weekday'; weekday: number; which: 'bare' | 'this' | 'next' }
  /** "within 5 days", "10 business days from the date of this letter". */
  | { type: 'days'; count: number; business: boolean }
  | { type: 'weeks'; count: number }
  | { type: 'today' }
  | { type: 'tomorrow' }
  | { type: 'end_of_week' }
  | { type: 'end_of_month' };

export type DateSaid =
  /** A day and a month were written. The year only if the email states it. */
  | { kind: 'calendar'; day: number; month: number; year: number | null; weekday: number | null }
  /** "03/04": it could be 3 April or 4 March. The reader does not choose. */
  | { kind: 'numeric'; first: number; second: number; year: number | null; weekday: number | null }
  /** "by Friday": it depends on when the email was sent. */
  | { kind: 'relative'; rule: RelativeRule };

export type TimeSaid =
  | { kind: 'clock'; hour: number; minute: number; words: string }
  /** "midnight": the start of that day or the end of it. The reader does not choose. */
  | { kind: 'midnight'; words: string }
  /** "end of day", "close of business": words, not a clock time. */
  | { kind: 'words'; words: string };

export type ZoneSaid = {
  /** The words in the email that state the zone: "ET", "Eastern Time", "UTC+5:30". */
  said: string;
  /** The zone those words mean, when they can mean only one. */
  iana: string | null;
  /** When the words can mean more than one zone ("IST", "CST"): the possibilities. */
  candidates: string[];
  /** "EST" names winter time and "EDT" summer time. Kept so code can check it against the date. */
  season: 'standard' | 'daylight' | null;
};

export type Found = {
  /** A short name for the deadline, taken from the sentence. The student can change it. */
  title: string;
  /** The exact sentence from the email, copied character for character. */
  sentence: string;
  /** The words in that sentence that give the date. */
  dateWords: string;
  date: DateSaid;
  time: TimeSaid | null;
  /** Only when the email states a zone. Never guessed. */
  zone: ZoneSaid | null;
  /** True when the sentence sits in an older message quoted inside the email. */
  quoted: boolean;
  /** The day the email says it was sent, when it has a "Date:" or "Sent:" line with a full date. */
  sentOn: Ymd | null;
};

export interface DeadlineReader {
  readonly name: string;
  readonly isStandIn: boolean;
  read(text: string): Promise<Found[]>;
}

// ---------- word lists (general English, not tied to any test email) ----------

const MONTH_INDEX: Record<string, number> = {
  january: 1,
  jan: 1,
  february: 2,
  feb: 2,
  march: 3,
  mar: 3,
  april: 4,
  apr: 4,
  may: 5,
  june: 6,
  jun: 6,
  july: 7,
  jul: 7,
  august: 8,
  aug: 8,
  september: 9,
  sept: 9,
  sep: 9,
  october: 10,
  oct: 10,
  november: 11,
  nov: 11,
  december: 12,
  dec: 12,
};
const WEEKDAY_INDEX: Record<string, number> = {
  sunday: 0,
  sun: 0,
  monday: 1,
  mon: 1,
  tuesday: 2,
  tues: 2,
  tue: 2,
  wednesday: 3,
  wed: 3,
  thursday: 4,
  thurs: 4,
  thur: 4,
  thu: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
  sat: 6,
};
const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fourteen: 14, fifteen: 15, twenty: 20, thirty: 30 };

const MONTH = '(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)\\.?';
const WEEKDAY = '(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tues|tue|wed|thurs|thur|thu|fri|sat)\\.?';
const ORD = '(?:st|nd|rd|th)?';
const COUNT = '(\\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|fourteen|fifteen|twenty|thirty)';

/** Zone words that can mean only one zone. Upper-case abbreviations are matched exactly as written. */
const ZONE_ABBR: Record<string, { iana: string | null; candidates?: string[]; season?: 'standard' | 'daylight' }> = {
  ET: { iana: 'America/New_York' },
  EST: { iana: 'America/New_York', season: 'standard' },
  EDT: { iana: 'America/New_York', season: 'daylight' },
  CT: { iana: 'America/Chicago' },
  CDT: { iana: 'America/Chicago', season: 'daylight' },
  // "CST" is US Central winter time and also China Standard Time.
  CST: { iana: null, candidates: ['America/Chicago', 'Asia/Shanghai'] },
  MT: { iana: 'America/Denver' },
  MST: { iana: 'America/Denver', season: 'standard' },
  MDT: { iana: 'America/Denver', season: 'daylight' },
  PT: { iana: 'America/Los_Angeles' },
  PST: { iana: 'America/Los_Angeles', season: 'standard' },
  PDT: { iana: 'America/Los_Angeles', season: 'daylight' },
  GMT: { iana: 'UTC' },
  UTC: { iana: 'UTC' },
  // "BST" is British Summer Time and also Bangladesh Standard Time.
  BST: { iana: null, candidates: ['Europe/London', 'Asia/Dhaka'] },
  CET: { iana: 'Europe/Berlin', season: 'standard' },
  CEST: { iana: 'Europe/Berlin', season: 'daylight' },
  // "IST" is India, Ireland and Israel.
  IST: { iana: null, candidates: ['Asia/Kolkata', 'Europe/Dublin', 'Asia/Jerusalem'] },
  AEST: { iana: 'Australia/Sydney', season: 'standard' },
  AEDT: { iana: 'Australia/Sydney', season: 'daylight' },
  SGT: { iana: 'Asia/Singapore' },
  HKT: { iana: 'Asia/Hong_Kong' },
  JST: { iana: 'Asia/Tokyo' },
};

const ZONE_NAMES: { re: RegExp; iana: string; season?: 'standard' | 'daylight' }[] = [
  { re: /\beastern standard time\b/i, iana: 'America/New_York', season: 'standard' },
  { re: /\beastern daylight time\b/i, iana: 'America/New_York', season: 'daylight' },
  { re: /\beastern(?: time)?\b/i, iana: 'America/New_York' },
  { re: /\bcentral standard time\b/i, iana: 'America/Chicago', season: 'standard' },
  { re: /\bcentral daylight time\b/i, iana: 'America/Chicago', season: 'daylight' },
  { re: /\bcentral time\b/i, iana: 'America/Chicago' },
  { re: /\bmountain time\b/i, iana: 'America/Denver' },
  { re: /\bpacific standard time\b/i, iana: 'America/Los_Angeles', season: 'standard' },
  { re: /\bpacific daylight time\b/i, iana: 'America/Los_Angeles', season: 'daylight' },
  { re: /\bpacific(?: time)?\b/i, iana: 'America/Los_Angeles' },
  { re: /\bindia(?:n)? standard time\b/i, iana: 'Asia/Kolkata' },
  { re: /\b(?:india|indian|mumbai|delhi|bangalore|bengaluru|chennai|kolkata) time\b/i, iana: 'Asia/Kolkata' },
  { re: /\bnew york time\b/i, iana: 'America/New_York' },
  { re: /\b(?:boston|washington|philadelphia|atlanta|miami) time\b/i, iana: 'America/New_York' },
  { re: /\bchicago time\b/i, iana: 'America/Chicago' },
  { re: /\b(?:los angeles|california|san francisco|seattle) time\b/i, iana: 'America/Los_Angeles' },
  { re: /\b(?:london|uk|british) time\b/i, iana: 'Europe/London' },
  { re: /\bgreenwich mean time\b/i, iana: 'UTC' },
  { re: /\b(?:sydney|melbourne) time\b/i, iana: 'Australia/Sydney' },
  { re: /\bsingapore time\b/i, iana: 'Asia/Singapore' },
  { re: /\bkathmandu time\b|\bnepal time\b/i, iana: 'Asia/Kathmandu' },
];

/** Fixed offsets that are not whole hours and belong to one place with no daylight saving. */
const ODD_OFFSETS: Record<string, string> = { '+5:30': 'Asia/Kolkata', '+5:45': 'Asia/Kathmandu', '+9:30': 'Australia/Darwin', '+8:45': 'Australia/Eucla', '+6:30': 'Asia/Yangon', '+4:30': 'Asia/Kabul' };

const TIME = '(?:(\\d{1,2})(?::(\\d{2}))?\\s*(a\\.?m\\.?|p\\.?m\\.?)|(?<![\\d:])([01]?\\d|2[0-3]):([0-5]\\d)(?![\\d:])|(noon|midday)|(midnight)|(end of (?:the )?(?:business )?day|eod|close of business|cob|end of business))';

/** A cue word, then perhaps a time, then the date: "by 5 PM ET on", "no later than", "due". */
const CUE_BEFORE = new RegExp(
  `(\\bby|\\bbefore|\\buntil|\\btill|\\bno later than|\\bnot later than|\\bon or before|\\bdue(?: on| by| date(?: is| of)?:?)?|\\bdeadline(?: is| of| will be| has been (?:extended|moved) to| is now|:)?|\\bcloses?(?: on| at)?|\\bexpires?(?: on)?|\\bends?(?: on)?|\\bextended (?:to|until)|\\b(?:moved|postponed|pushed|changed) to|\\bis now|\\bthrough)\\s+(?:(?:the\\s+)?${TIME}\\s*(?:\\(?[A-Za-z][A-Za-z+:\\d ]{1,24}?\\)?\\s+)?(?:on\\s+|of\\s+|,\\s*)?)?(?:the\\s+)?$`,
  'i',
);

/** Anywhere in the sentence: this sentence is about a deadline. */
const CUE_ANYWHERE = /\b(deadline|due date|due|last (?:day|date|chance)|cut-?off|closing date|must be (?:received|submitted|completed|paid|returned|postmarked|uploaded|signed))\b/i;

/** The date just before this is a past or reference date, not a deadline. */
const NOT_A_DEADLINE_BEFORE = /\b(?:was|were|originally|previously|formerly|had been|used to be|instead of|rather than|received on|received|sent on|sent|dated|posted on|issued on|as of|since|starting|starts? on|begins? on|began on|opens? on|opened on|held on|took place on|met on|paid on)\s+(?:on\s+|due\s+|due on\s+)?(?:the\s+)?$/i;

const AWAY_BEFORE_UNTIL = /\b(?:closed|away|out of (?:the )?office|on leave|on holiday|on vacation|unavailable|not available|travelling|traveling)\b[^.]{0,30}$/i;

// ---------- splitting the email into exact sentences ----------

type Piece = { text: string; quoted: boolean; subject: boolean };

const HEADER_LINE = /^(from|to|cc|bcc|date|sent|subject|reply-to):\s*(.*)$/i;
const QUOTE_START = /^(?:on .{5,120} wrote:|-{2,}\s*(?:original|forwarded) message\s*-{2,}|_{5,}|begin forwarded message:?)\s*$/i;
const LIST_MARK = /^\s*(?:[-*•–]|\d{1,2}[.)])\s+/;
const NO_BREAK_AFTER = /(?:\b(?:a\.m|p\.m|mr|mrs|ms|dr|prof|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec|mon|tues|tue|wed|thurs|thur|thu|fri|sat|sun|no|st|e\.g|i\.e|etc|approx|dept|univ)|\b[A-Za-z])\.$/i;

function splitSentences(paragraph: string): string[] {
  const out: string[] = [];
  let start = 0;
  for (let i = 0; i < paragraph.length; i++) {
    const ch = paragraph[i];
    if (ch !== '.' && ch !== '?' && ch !== '!') continue;
    const next = paragraph.slice(i + 1);
    if (next.length > 0 && !/^["')\]]?\s/.test(next)) continue; // not followed by a space: "5.30", "example.com"
    if (ch === '.' && NO_BREAK_AFTER.test(paragraph.slice(Math.max(0, i - 6), i + 1)) && !/^\s*\n\s*\n/.test(next)) {
      // After an abbreviation, only a capital letter that clearly starts a new sentence breaks.
      if (!/^\s+(?:Please|We|You|If|The|This|Thank|Thanks|Kind|Best|Regards|It|Your|Our|I)\b/.test(next)) continue;
    }
    const after = /^["')\]]?/.exec(next)?.[0].length ?? 0;
    const piece = paragraph.slice(start, i + 1 + after);
    if (piece.trim()) out.push(piece.trim());
    start = i + 1 + after;
  }
  const rest = paragraph.slice(start).trim();
  if (rest) out.push(rest);
  return out;
}

/** Cuts the email into sentences. Each one is an exact substring of the email. */
export function sentencesOf(email: string): Piece[] {
  const pieces: Piece[] = [];
  const lines = email.replace(/\r\n?/g, '\n').split('\n');
  let quoted = false;
  let para: string[] = [];
  let paraQuoted = false;
  const flush = () => {
    if (para.length === 0) return;
    for (const s of splitSentences(para.join('\n'))) pieces.push({ text: s, quoted: paraQuoted, subject: false });
    para = [];
  };
  for (const line of lines) {
    const isQuoteLine = /^\s*>/.test(line);
    if (QUOTE_START.test(line.trim())) {
      flush();
      quoted = true;
      continue;
    }
    const header = HEADER_LINE.exec(line.trim());
    if (header) {
      flush();
      if (header[1].toLowerCase() === 'subject' && header[2].trim()) pieces.push({ text: header[2].trim(), quoted: quoted || isQuoteLine, subject: true });
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    const lineQuoted = quoted || isQuoteLine;
    const startsNew = LIST_MARK.test(line) || lineQuoted !== paraQuoted || (para.length > 0 && para[para.length - 1].trim().length < 40 && /[^,;:]$/.test(para[para.length - 1].trim()) && !/[a-z,]$/.test(para[para.length - 1].trim()));
    if (startsNew) flush();
    if (para.length === 0) paraQuoted = lineQuoted;
    para.push(line);
  }
  flush();
  return pieces;
}

// ---------- finding what a sentence says ----------

type Mention = { start: number; end: number; words: string; date: DateSaid; rangeStart?: boolean };

function weekdayOf(raw: string | undefined): number | null {
  if (!raw) return null;
  const k = raw.toLowerCase().replace(/\./g, '');
  return k in WEEKDAY_INDEX ? WEEKDAY_INDEX[k] : null;
}

function monthOf(raw: string): number {
  return MONTH_INDEX[raw.toLowerCase().replace(/\./g, '')] ?? 0;
}

function validDay(day: number, month: number): boolean {
  return month >= 1 && month <= 12 && day >= 1 && day <= [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

function countOf(raw: string): number {
  const k = raw.toLowerCase();
  return k in NUMBER_WORDS ? NUMBER_WORDS[k] : Number(k);
}

function findDates(s: string): Mention[] {
  const found: Mention[] = [];
  const add = (m: RegExpMatchArray, date: DateSaid | null) => {
    if (date && m.index !== undefined) found.push({ start: m.index, end: m.index + m[0].length, words: m[0].trim(), date });
  };

  // "Friday, July 16, 2027", "Jul. 16th", "July 10-16"
  for (const m of s.matchAll(new RegExp(`(?:\\b${WEEKDAY},?\\s+)?\\b${MONTH}\\s+(\\d{1,2})${ORD}(?:\\s*[–-]\\s*(\\d{1,2})${ORD})?(?:,?\\s+(\\d{4}))?\\b`, 'gi'))) {
    const month = monthOf(m[2]);
    const day = Number(m[4] ?? m[3]);
    add(m, validDay(day, month) ? { kind: 'calendar', day, month, year: m[5] ? Number(m[5]) : null, weekday: m[4] ? null : weekdayOf(m[1]) } : null);
  }
  // "16 July 2027", "the 16th of July"
  for (const m of s.matchAll(new RegExp(`(?:\\b${WEEKDAY},?\\s+)?(?:\\bthe\\s+)?\\b(\\d{1,2})${ORD}\\s+(?:of\\s+)?${MONTH}(?:,?\\s+(\\d{4}))?\\b`, 'gi'))) {
    const month = monthOf(m[3]);
    const day = Number(m[2]);
    add(m, validDay(day, month) ? { kind: 'calendar', day, month, year: m[4] ? Number(m[4]) : null, weekday: weekdayOf(m[1]) } : null);
  }
  // "2027-07-16"
  for (const m of s.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) {
    const month = Number(m[2]);
    const day = Number(m[3]);
    add(m, validDay(day, month) ? { kind: 'calendar', day, month, year: Number(m[1]), weekday: null } : null);
  }
  // "7/16/2027", "16/07/27", "03/04", "16.07.2027", "07-16-2027"
  for (const m of s.matchAll(/(?<![\d/.-])(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?(?![\d/])|(?<![\d/.-])(\d{1,2})([.-])(\d{1,2})\5(\d{4})(?!\d)/g)) {
    const first = Number(m[1] ?? m[4]);
    const second = Number(m[2] ?? m[6]);
    const yearRaw = m[3] ?? m[7];
    const year = yearRaw ? (yearRaw.length === 2 ? 2000 + Number(yearRaw) : Number(yearRaw)) : null;
    if (first > 12 && validDay(first, second)) add(m, { kind: 'calendar', day: first, month: second, year, weekday: null });
    else if (second > 12 && validDay(second, first)) add(m, { kind: 'calendar', day: second, month: first, year, weekday: null });
    else if (first === second && validDay(first, second)) add(m, { kind: 'calendar', day: first, month: second, year, weekday: null });
    else if (first >= 1 && first <= 12 && second >= 1 && second <= 12) add(m, { kind: 'numeric', first, second, year, weekday: null });
  }
  // "within 5 days", "in two weeks", "10 business days from the date of this letter"
  for (const m of s.matchAll(new RegExp(`\\b(?:within|in)\\s+(?:the\\s+next\\s+)?${COUNT}\\s+(business\\s+|working\\s+|calendar\\s+)?(days?|weeks?)\\b`, 'gi'))) {
    const count = countOf(m[1]);
    add(m, /week/i.test(m[3]) ? { kind: 'relative', rule: { type: 'weeks', count } } : { kind: 'relative', rule: { type: 'days', count, business: /business|working/i.test(m[2] ?? '') } });
  }
  for (const m of s.matchAll(new RegExp(`\\b${COUNT}\\s+(business\\s+|working\\s+|calendar\\s+)?(days?|weeks?)\\s+(?:from|of|after)\\s+(?:today|now|the date of this (?:letter|email|message|notice)|receipt|receiving this|this (?:letter|email|message|notice))`, 'gi'))) {
    const count = countOf(m[1]);
    add(m, /week/i.test(m[3]) ? { kind: 'relative', rule: { type: 'weeks', count } } : { kind: 'relative', rule: { type: 'days', count, business: /business|working/i.test(m[2] ?? '') } });
  }
  for (const m of s.matchAll(/\bend of (?:the|this) (week|month)\b/gi)) add(m, { kind: 'relative', rule: { type: m[1].toLowerCase() === 'week' ? 'end_of_week' : 'end_of_month' } });
  for (const m of s.matchAll(/\b(tomorrow|today|tonight)\b/gi)) add(m, { kind: 'relative', rule: { type: m[1].toLowerCase() === 'tomorrow' ? 'tomorrow' : 'today' } });
  // "Friday", "this Friday", "next Friday"
  for (const m of s.matchAll(/\b(?:(this coming|this|next|coming)\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/gi)) {
    const which = !m[1] ? 'bare' : /next/i.test(m[1]) ? 'next' : 'this';
    add(m, { kind: 'relative', rule: { type: 'weekday', weekday: WEEKDAY_INDEX[m[2].toLowerCase()], which } });
  }

  // Keep the longest reading where two overlap ("Friday, July 16" beats "Friday").
  found.sort((a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start);
  const kept: Mention[] = [];
  for (const f of found) if (!kept.some((k) => f.start < k.end && f.end > k.start)) kept.push(f);
  kept.sort((a, b) => a.start - b.start);

  // "between July 10 and July 16", "from July 10 to July 16": the deadline is the end of the range.
  for (let i = 0; i + 1 < kept.length; i++) {
    const between = s.slice(kept[i].end, kept[i + 1].start);
    const before = s.slice(Math.max(0, kept[i].start - 12), kept[i].start);
    if (/^\s*(?:and|to|through|thru|until|till|–|-|—)\s*(?:the\s+)?$/i.test(between) && /\b(?:between|from)\s+(?:the\s+)?$/i.test(before)) kept[i].rangeStart = true;
    else if (/^\s*(?:–|-|—|to|through)\s*$/i.test(between) && kept[i].date.kind === 'calendar' && kept[i + 1].date.kind === 'calendar') kept[i].rangeStart = true;
  }
  return kept;
}

type TimeHit = { start: number; end: number; time: TimeSaid };

function findTimes(s: string): TimeHit[] {
  const out: TimeHit[] = [];
  for (const m of s.matchAll(new RegExp(TIME, 'gi'))) {
    if (m.index === undefined) continue;
    let time: TimeSaid | null = null;
    if (m[3]) {
      let h = Number(m[1]) % 12;
      if (/^p/i.test(m[3])) h += 12;
      if (Number(m[1]) >= 1 && Number(m[1]) <= 12) time = { kind: 'clock', hour: h, minute: Number(m[2] ?? 0), words: m[0].trim() };
    } else if (m[4]) time = { kind: 'clock', hour: Number(m[4]), minute: Number(m[5]), words: m[0].trim() };
    else if (m[6]) time = { kind: 'clock', hour: 12, minute: 0, words: m[0].trim() };
    else if (m[7]) time = { kind: 'midnight', words: m[0].trim() };
    else if (m[8]) time = { kind: 'words', words: m[0].trim() };
    if (time) out.push({ start: m.index, end: m.index + m[0].length, time });
  }
  return out;
}

function zoneFromOffset(said: string): ZoneSaid | null {
  const m = /\b(?:UTC|GMT)\s?([+-])\s?(\d{1,2})(?::?(\d{2}))?\b/i.exec(said);
  if (!m) return null;
  const hours = Number(m[2]);
  const minutes = Number(m[3] ?? 0);
  if (hours > 14 || minutes > 59) return null;
  if (minutes === 0) return { said: m[0], iana: hours === 0 ? 'UTC' : `Etc/GMT${m[1] === '+' ? '-' : '+'}${hours}`, candidates: [], season: null };
  const odd = ODD_OFFSETS[`${m[1]}${hours}:${String(minutes).padStart(2, '0')}`];
  return odd ? { said: m[0], iana: odd, candidates: [], season: null } : { said: m[0], iana: null, candidates: [], season: null };
}

/** The zone a piece of text states, if it states one. "Local time" and "your time" state nothing. */
export function findZone(text: string, afterTime: boolean): ZoneSaid | null {
  const offset = zoneFromOffset(text);
  if (offset) return offset;
  for (const z of ZONE_NAMES) {
    const m = z.re.exec(text);
    // "Eastern" and "Pacific" on their own only count next to a clock time.
    if (m && (afterTime || / time\b/i.test(m[0]))) return { said: m[0], iana: z.iana, candidates: [], season: z.season ?? null };
  }
  if (afterTime) {
    const m = /\(?\b([A-Z]{2,4})\b\)?/.exec(text);
    const hit = m ? ZONE_ABBR[m[1]] : undefined;
    if (m && hit) return { said: m[1], iana: hit.iana, candidates: hit.candidates ?? [], season: hit.season ?? null };
  }
  return null;
}

function clean(title: string): string {
  const t = title
    .replace(/\s+/g, ' ')
    .replace(/^(?:please|kindly|you must|you need to|you should|we ask that you|remember to|be sure to)\s+/i, '')
    .replace(/^(?:your|the|a|an|all|any|this|that|our|their|his|her)\s+/i, '')
    .replace(/^(?:completed|signed|final|required)\s+(?=\w+\s+\w)/i, (m) => m)
    .trim();
  const short = t.length > 48 ? `${t.slice(0, 48).replace(/\s+\S*$/, '')}` : t;
  return short ? short[0].toUpperCase() + short.slice(1) : '';
}

const ACTION = '(?:submit|send|return|upload|complete|pay|provide|file|confirm|accept|sign|finish|turn in|hand in|email|mail|register for|enrol in|enroll in|apply for|respond to|reply to|book|schedule)';

/** A short name for the deadline, from the words of the sentence. */
export function titleFrom(sentence: string, dateStart: number, subject: string | null): string {
  // Work on the clause the date sits in, so "A is due July 16, and B is due July 30" gives two names.
  const clauseStart = Math.max(sentence.lastIndexOf(', and ', dateStart), sentence.lastIndexOf('; ', dateStart), sentence.lastIndexOf(' and the ', dateStart));
  const clause = sentence.slice(clauseStart > 0 ? clauseStart + 2 : 0).replace(/^and\s+/i, '');
  const tries: RegExp[] = [
    new RegExp(`\\b${ACTION}\\s+(?:us\\s+|in\\s+|back\\s+)?((?:your|the|a|an|all|any|this|our)?\\s*[^,.;:()]{3,60}?)\\s+(?:to\\s+[^,.;:]{2,40}?\\s+)?(?:by|before|no later than|not later than|on or before|until|within|in the next)\\b`, 'i'),
    /\b((?:your|the|a|an|this|our)?\s*[^,.;:()]{3,50}?)\s+(?:is|are|will be|remains?)\s+(?:now\s+)?due\b/i,
    /\bdeadline\s+(?:for|to)\s+(?:submit(?:ting)?\s+|pay(?:ing)?\s+|send(?:ing)?\s+|return(?:ing)?\s+|accept(?:ing)?\s+)?((?:your|the|a|an|this|our)?\s*[^,.;:()]{3,50}?)\s+(?:is|will be|has been|was|:)/i,
    /\b((?:your|the|a|an|this|our)?\s*[^,.;:()]{3,50}?)\s+(?:deadline|due date)\b/i,
    /\b((?:your|the|a|an|this|our)?\s*[^,.;:()]{3,50}?)\s+(?:closes|expires|ends|must be (?:received|submitted|completed|paid|returned|postmarked|uploaded|signed))\b/i,
    /\byou have (?:until|till)\b[^,.;:]{0,40}?\bto\s+([^,.;:()]{3,50})/i,
  ];
  for (const re of tries) {
    const m = re.exec(clause);
    const t = m ? clean(m[1]) : '';
    if (t && !/^(?:it|this|that|they|we|you|there|which|what|i)$/i.test(t)) return t;
  }
  const s = subject ? clean(subject.replace(/^(?:(?:re|fwd?|fw):\s*)+/i, '').replace(/\b(?:reminder|action required|important|urgent)\s*[:–-]\s*/i, '')) : '';
  return s || 'Deadline';
}

function ymdFromHeader(value: string): Ymd | null {
  for (const m of findDates(value)) {
    if (m.date.kind === 'calendar' && m.date.year !== null) return { year: m.date.year, month: m.date.month, day: m.date.day };
  }
  return null;
}

/** The day the email says it was sent: its first "Date:" or "Sent:" line outside any quoted message. */
export function sentDateOf(email: string): Ymd | null {
  for (const line of email.replace(/\r\n?/g, '\n').split('\n')) {
    if (QUOTE_START.test(line.trim()) || /^\s*>/.test(line)) return null;
    const h = HEADER_LINE.exec(line.trim());
    if (h && /^(date|sent)$/i.test(h[1])) return ymdFromHeader(h[2]);
  }
  return null;
}

/** Reads date words such as "Friday, July 16" or "within 10 business days" with the same rules as the stand-in. */
export function parseDateWords(words: string): DateSaid | null {
  return findDates(words).find((m) => !m.rangeStart)?.date ?? null;
}

/** Reads time words such as "5 PM", "17:00", "midnight" or "end of day". */
export function parseTimeWords(words: string): TimeSaid | null {
  return findTimes(words)[0]?.time ?? null;
}

function sameDate(a: DateSaid, b: DateSaid): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * The scripted stand-in: plain rules about how deadlines are usually written.
 * It is NOT an AI and it will miss deadlines that are phrased in ways it has no
 * rule for. That is why every find is shown with its sentence and saved only
 * after the student confirms it.
 */
export class ScriptedDeadlineReader implements DeadlineReader {
  readonly name: string = 'Scripted stand-in (date rules, not an AI)';
  readonly isStandIn = true;

  async read(text: string): Promise<Found[]> {
    const email = text.slice(0, 20_000);
    const pieces = sentencesOf(email);
    const sentOn = sentDateOf(email);
    const subject = pieces.find((p) => p.subject && !p.quoted)?.text ?? null;

    // A line such as "All times are Eastern Time" states the zone for the whole email.
    let everywhere: ZoneSaid | null = null;
    for (const p of pieces) {
      if (p.quoted) continue;
      const m = /\b(?:all\s+)?(?:times|deadlines|dates and times)\s+(?:are|listed|shown|given)\s+(?:are\s+)?(?:in\s+)?([^.]{2,40})/i.exec(p.text);
      if (m) everywhere = findZone(m[1], true);
      if (everywhere) break;
    }

    const out: (Found & { subject: boolean })[] = [];
    for (const p of pieces) {
      const s = p.text;
      const dates = findDates(s);
      if (dates.length === 0) continue;
      const times = findTimes(s);
      const aboutDeadline = CUE_ANYWHERE.test(s);
      for (const d of dates) {
        if (d.rangeStart) continue;
        const before = s.slice(Math.max(0, d.start - 80), d.start);
        if (NOT_A_DEADLINE_BEFORE.test(before)) continue;
        const cue = CUE_BEFORE.exec(before);
        if (cue && /^(?:until|till)/i.test(cue[1]) && AWAY_BEFORE_UNTIL.test(before.slice(0, cue.index))) continue;
        // A bare weekday needs a cue right before it. "See you Friday" is not a deadline.
        const bare = d.date.kind === 'relative';
        // "Within 10 business days" and "10 days from the date of this letter" are deadlines by themselves.
        const counted = d.date.kind === 'relative' && (d.date.rule.type === 'days' || d.date.rule.type === 'weeks') && /^within\b|\b(?:from|of|after)\b/i.test(d.words);
        if (!cue && !counted && !(aboutDeadline && !bare) && !(aboutDeadline && bare && /\b(?:is|are|on|for)\s+(?:this\s+|next\s+|the\s+)?$/i.test(before))) continue;

        // The time written next to this date, or the only time in a sentence with one date.
        const real = dates.filter((x) => !x.rangeStart);
        const near = times.find((t) => (t.start >= d.end && t.start - d.end <= 14 && /^[\s,]*(?:at|by|@|before)?\s*$/i.test(s.slice(d.end, t.start))) || (t.end <= d.start && d.start - t.end <= 34 && !/[.;]/.test(s.slice(t.end, d.start))));
        const time = near ?? (real.length === 1 && times.length === 1 ? times[0] : undefined);
        let zone: ZoneSaid | null = null;
        if (time) zone = findZone(s.slice(time.end, time.end + 28), true);
        if (!zone) zone = findZone(s, false);
        if (!zone && everywhere) zone = everywhere;

        out.push({ title: titleFrom(s, d.start, subject), sentence: s, dateWords: d.words, date: d.date, time: time?.time ?? null, zone, quoted: p.quoted, sentOn, subject: p.subject });
      }
    }

    // The same date in the subject line and in the body is one deadline: keep the body sentence.
    const kept = out.filter((f, i) => !out.some((g, j) => j !== i && sameDate(f.date, g.date) && ((f.subject && !g.subject) || (f.subject === g.subject && f.quoted && !g.quoted) || (f.subject === g.subject && f.quoted === g.quoted && j < i && f.sentence === g.sentence))));
    return kept.map((f) => ({ title: f.title, sentence: f.sentence, dateWords: f.dateWords, date: f.date, time: f.time, zone: f.zone, quoted: f.quoted, sentOn: f.sentOn }));
  }
}

// ---------- the shape of a find, for checking what comes back from a browser or a model ----------

const YmdSchema = z.object({ year: z.number().int().min(2000).max(2100), month: z.number().int().min(1).max(12), day: z.number().int().min(1).max(31) }).strict();
const WeekdaySchema = z.number().int().min(0).max(6).nullable();
const YearSchema = z.number().int().min(2000).max(2100).nullable();

export const FoundSchema = z
  .object({
    title: z.string().max(120),
    sentence: z.string().min(1).max(2000),
    dateWords: z.string().min(1).max(120),
    date: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('calendar'), day: z.number().int().min(1).max(31), month: z.number().int().min(1).max(12), year: YearSchema, weekday: WeekdaySchema }).strict(),
      z.object({ kind: z.literal('numeric'), first: z.number().int().min(1).max(12), second: z.number().int().min(1).max(12), year: YearSchema, weekday: WeekdaySchema }).strict(),
      z
        .object({
          kind: z.literal('relative'),
          rule: z.discriminatedUnion('type', [
            z.object({ type: z.literal('weekday'), weekday: z.number().int().min(0).max(6), which: z.enum(['bare', 'this', 'next']) }).strict(),
            z.object({ type: z.literal('days'), count: z.number().int().min(1).max(366), business: z.boolean() }).strict(),
            z.object({ type: z.literal('weeks'), count: z.number().int().min(1).max(52) }).strict(),
            z.object({ type: z.literal('today') }).strict(),
            z.object({ type: z.literal('tomorrow') }).strict(),
            z.object({ type: z.literal('end_of_week') }).strict(),
            z.object({ type: z.literal('end_of_month') }).strict(),
          ]),
        })
        .strict(),
    ]),
    time: z
      .discriminatedUnion('kind', [
        z.object({ kind: z.literal('clock'), hour: z.number().int().min(0).max(23), minute: z.number().int().min(0).max(59), words: z.string().max(40) }).strict(),
        z.object({ kind: z.literal('midnight'), words: z.string().max(40) }).strict(),
        z.object({ kind: z.literal('words'), words: z.string().max(40) }).strict(),
      ])
      .nullable(),
    zone: z.object({ said: z.string().min(1).max(60), iana: z.string().max(60).nullable(), candidates: z.array(z.string().max(60)).max(6), season: z.enum(['standard', 'daylight']).nullable() }).strict().nullable(),
    quoted: z.boolean(),
    sentOn: YmdSchema.nullable(),
  })
  .strict();

/**
 * Checks a find against the email it is said to come from, and removes anything the email does not
 * actually say. Used for finds that come back from a browser or from a model: the sentence must be in
 * the email word for word, and a zone or a year counts only if the email states it.
 */
export function checkAgainstEmail(found: Found, email: string): Found | null {
  if (!found.sentence.trim() || !email.includes(found.sentence)) return null;
  if (!found.sentence.includes(found.dateWords)) return null;
  const lower = email.toLowerCase();
  const out: Found = { ...found };
  if (out.zone && !lower.includes(out.zone.said.toLowerCase())) out.zone = null;
  if (out.date.kind !== 'relative' && out.date.year !== null) {
    const y = String(out.date.year);
    // A year counts only if the date words themselves write it, in full or as the last two digits of a
    // numeric date. The same year appearing somewhere else in the email (its sent date, say) does not count.
    if (!found.dateWords.includes(y) && !new RegExp(`[/.-]${y.slice(2)}$`).test(found.dateWords.trim())) out.date = { ...out.date, year: null };
  }
  // A time counts only if its words are in the sentence. Otherwise the student is asked.
  if (out.time && !found.sentence.toLowerCase().includes(out.time.words.toLowerCase())) out.time = null;
  if (out.sentOn && !sentDateOf(email)) out.sentOn = null;
  return out;
}
