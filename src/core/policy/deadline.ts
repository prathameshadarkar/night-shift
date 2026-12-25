// "They need an answer before you wake", worked out from the TIME in the message.
//
// The wake-up reason used to be a list of phrases ("within the hour", "by close of business
// today"). A deadline worded any other way was missed. This reads the clock time the other side
// gives, places it on their calendar, and compares it with the moment the student wakes.
// Plain code, no AI: it runs inside the limits check, whatever a model decided.
import { addLocalDays, zonedParts, zonedToUtc } from '../time';
import { timeTokens } from './patterns';

/** Words that make a time a limit rather than an appointment: "by 4 PM", "lapses at 10 AM", "until noon". */
const LIMIT_RE = /\b(by|before|until|till|no later than|not later than|at the latest|latest|within|in the next|for the next|from now|only for|you have|you'?ve got|today|tonight|deadline|due|lapses?|lapsing|expires?|expiring|cut-?off|closes?|closing|runs? out|only (?:have|got)|or (?:it|we|i|the)\b)/i;
/** They want something back from the student, or something is lost without it. */
const ANSWER_RE = /\b(need(?! anything| any\b| help| more| further)|hear from you|know|let (?:me|us) know|confirm|reply|respond|response|answer|get back to (?:me|us)|yes or no|say yes|decide|decision|accept|choose|tell (?:me|us)|sign|call (?:me|us)|(?:want|take|grab|claim) (?:it|this|that|the)|interested)\b/i;
const LOSS_RE = /\b(lapses?|lapsing|expires?|expiring|released?|releasing|goes (?:in)?to|going (?:in)?to|go to the next|back (?:in|into|to) the|nothing (?:until|till)|no longer|last (?:one|slot|spot|seat|chance|place)|give[ns]? (?:it |your \w+ )?(?:away|to)|lose|lost|forfeit\w*|cancel\w*|withdraw\w*|can(?:no|')t (?:reinstate|hold|keep|extend)|reapply|next (?:person|student|applicant|candidate))\b/i;
/** "No need to reply", "no rush": the message itself says nothing is wanted. */
const NOTHING_WANTED_RE = /\bno (?:need|rush|hurry|action)\b|\bnothing (?:more |further |else )?(?:is )?(?:needed|required)\b|\b(?:don'?t|do not) need to\b|\bat your (?:convenience|leisure)\b|\bwhenever (?:you|suits)\b/i;
/**
 * Their own promise or their opening hours, not a limit on the student: "we aim to respond within 2 hours",
 * "we'll confirm by 5 PM today", "open until 5 PM". A clause that asks something of the student is never this.
 */
const THEIR_OWN_RE = /\b(?:we|i|our (?:team|office|staff))(?:\b|')[^.?!]{0,25}(?:\b(?:aim|will|try|usually|normally|typically|generally|expect)\b|'ll\b)[^.?!]{0,30}\b(?:respond|reply|answer|get back|process|review|send|confirm|let you know|update|email|call)\b|\b(?:open|opening hours|office hours|hours are|in the office|reachable)\b[^.?!]{0,25}\b(?:until|till|to|from)\b/i;
const ASKS_OF_STUDENT_RE = /\b(?:your|need|needs|unless|from you|if you|you must|you have to)\b/i;
/** Something is demanded, for the case where no clock time is given: "a yes or no today, or it goes". */
const DEMAND_RE = /\b(need|must|have to|has to|yes or no|let (?:me|us) know|tell (?:me|us)|decide|decision)\b/i;
const END_OF_DAY_RE = /\b(end of (?:the |business )?day|close of business|cob|eod|end of today|before we close|when we close)\b/i;
const UNITS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15 };
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
/** "3", "three", "ninety", "forty-five", "a couple of" as a number. */
function numberOf(word: string): number | null {
  const w = word.toLowerCase().trim();
  if (/^\d+(\.\d+)?$/.test(w)) return Number(w);
  if (w === 'a couple of' || w === 'couple of') return 2;
  if (w === 'half an' || w === 'half a') return 0.5;
  if (w in UNITS) return UNITS[w];
  const [tens, unit] = w.split(/[-\s]/);
  if (tens in TENS) return TENS[tens] + (unit ? (UNITS[unit] ?? 0) : 0);
  return null;
}
const SMALL = Object.keys(UNITS).join('|');
const NUMBER = `(\\d+(?:\\.\\d+)?|a couple of|half an?|(?:${Object.keys(TENS).join('|')})(?:[- ](?:${SMALL}))?|${SMALL})`;
const UNIT = '(hours?|hrs?|minutes?|mins?)';
/** A span of time from now: "within two hours", "for the next three hours", "ninety minutes from now", "in 45 min". */
const SPAN_RES = [new RegExp(`\\b(?:within|in|for|only|have|got) (?:the )?(?:next |coming )?${NUMBER} ${UNIT}\\b`, 'i'), new RegExp(`\\b${NUMBER} ${UNIT} from now\\b`, 'i'), /\b(?:within|in) the (?:next )?(hour)\b/i];

export type ReplyDeadline = { at: Date; words: string };

function sentencesOf(text: string): string[] {
  // Clauses, not only sentences: in "by end of day today, otherwise it goes back tomorrow morning" the limit is today's.
  return text.split(/(?<=[.!?])\s+|\n+|;|,\s*(?=(?:otherwise|or|else|but|so|after that|and then|then)\b)/i).map((s) => s.trim()).filter(Boolean);
}

/**
 * The earliest moment by which the message says it needs an answer, or null when it sets no
 * limit for today or tomorrow. A limit on a named later day is left to the deadline reminders.
 */
export function replyDeadline(text: string, now: Date, theirTz: string): ReplyDeadline | null {
  // A limit only counts when the message as a whole wants an answer or says what is lost without one.
  if (!ANSWER_RE.test(text) && !LOSS_RE.test(text)) return null;
  const today = zonedParts(now, theirTz);
  const found: ReplyDeadline[] = [];
  for (const s of sentencesOf(text)) {
    // Clause by clause: "no rush on the transcript, but I need your yes by 4 PM" still has a limit in its second half.
    if (!LIMIT_RE.test(s) || NOTHING_WANTED_RE.test(s) || (THEIR_OWN_RE.test(s) && !ASKS_OF_STUDENT_RE.test(s))) continue;
    // "within two hours", "in the next 30 minutes", "within the hour"
    let span: ReplyDeadline | null = null;
    for (const re of SPAN_RES) {
      const rel = re.exec(s);
      if (!rel) continue;
      const n = rel.length === 2 ? 1 : numberOf(rel[1]);
      const unit = rel.length === 2 ? 'hour' : rel[2];
      if (n) span = { at: new Date(now.getTime() + n * (/^h/i.test(unit) ? 60 : 1) * 60_000), words: s };
      if (span) break;
    }
    if (span) {
      found.push(span);
      continue;
    }
    // Only today and tomorrow are placed here. A clause that names another day is about that day.
    const tomorrow = /\btomorrow\b|\btmrw\b|\btmr\b/i.test(s);
    // "Today" said outright wins over any other day the clause happens to mention ("the Friday section, but I need your OK today").
    const saysToday = /\b(today|tonight|this (?:morning|afternoon|evening))\b/i.test(s);
    const day = saysToday ? 'today' : namedDay(s, today);
    if (day === 'other' && !tomorrow) continue;
    const namesToday = day === 'today';
    const times = timeTokens(s);
    if (times.length === 0 && END_OF_DAY_RE.test(s)) times.push('17:00');
    // "A yes or no today, or it goes to the next person": no clock time, so the end of their working day (or of the evening).
    if (times.length === 0 && namesToday && !tomorrow && DEMAND_RE.test(s) && LOSS_RE.test(text)) times.push(/\btonight\b|this evening/i.test(s) ? '21:00' : '17:00');
    for (const t of times) {
      const [h0, minute] = t.split(':').map(Number);
      let hour = h0;
      // "6:30 this evening", "until 4 this afternoon": an hour before noon said of the afternoon or evening is PM.
      if (hour < 12 && /\b(this (?:afternoon|evening)|tonight|in the (?:afternoon|evening))\b/i.test(s) && !new RegExp(`\\b${hour % 12 || 12}(?::\\d\\d)?\\s?a\\.?m`, 'i').test(s)) hour += 12;
      const on = tomorrow ? addLocalDays(today, 1) : today;
      let at = zonedToUtc({ year: on.year, month: on.month, day: on.day, hour, minute }, theirTz).date;
      // "By 9 AM" written at 3 PM, with no day named, means the next 9 AM. "Midnight tonight" is the coming midnight.
      if (!tomorrow && at <= now && (!namesToday || t === '00:00')) at = new Date(at.getTime() + 86_400_000);
      // A limit that has already passed can't be met by waking anyone.
      if (at > now) found.push({ at, words: s });
    }
  }
  if (found.length === 0) return null;
  return found.sort((a, b) => a.at.getTime() - b.at.getTime())[0];
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/** Does the clause name a day? "today" when it names today's own weekday or date, "other" for any other day, null for none. */
function namedDay(clause: string, today: { year: number; month: number; day: number }): 'today' | 'other' | null {
  const weekday = new Date(Date.UTC(today.year, today.month - 1, today.day)).getUTCDay();
  const seen: boolean[] = [];
  for (const m of clause.matchAll(/\b(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:day|nesday|rsday|urday|sday)?s?\b/gi)) seen.push(WEEKDAYS[weekday].startsWith(m[1].toLowerCase().slice(0, 3)));
  const month = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*';
  for (const m of clause.matchAll(new RegExp(`\\b${month}\\.? (\\d{1,2})(?:st|nd|rd|th)?\\b`, 'gi'))) seen.push(MONTHS[today.month - 1].startsWith(m[1].toLowerCase()) && Number(m[2]) === today.day);
  for (const m of clause.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)? (?:of )?${month}\\b`, 'gi'))) seen.push(MONTHS[today.month - 1].startsWith(m[2].toLowerCase()) && Number(m[1]) === today.day);
  // "7/23" or "23/7": another day unless both readings could be today.
  for (const m of clause.matchAll(/\b(\d{1,2})\/(\d{1,2})(?:\/\d{2,4})?\b/g)) seen.push((Number(m[1]) === today.month && Number(m[2]) === today.day) || (Number(m[2]) === today.month && Number(m[1]) === today.day));
  if (/\b(next week|next month|this weekend|the weekend)\b/i.test(clause)) seen.push(false);
  // "the 23rd" on its own.
  for (const m of clause.matchAll(/\bthe (\d{1,2})(?:st|nd|rd|th)\b/gi)) seen.push(Number(m[1]) === today.day);
  if (seen.length === 0) return null;
  return seen.every(Boolean) ? 'today' : 'other';
}

