// Bank finder rules. Plain code, no AI, and nothing here touches the database,
// so the screen can use the same rules in the browser.
import { MONTH_NAMES, zonedParts } from '@/core/time';

// ---- Sorting. The student picks what matters. There is never a "best bank". ----

export type SortKey = 'nearest' | 'fee' | 'ssn';

export const SORTS: { key: SortKey; label: string }[] = [
  { key: 'nearest', label: 'Nearest' },
  { key: 'fee', label: 'Lowest fee' },
  { key: 'ssn', label: 'No SSN' },
];

export type Sortable = { name: string; distance: number; feeAmount: number | null; ssnRank: number };

/**
 * ssnRank: 0 = can open without a Social Security number, 1 = can, with a condition,
 * 2 = not confirmed, 3 = a Social Security number is needed.
 * A fee nobody has confirmed sorts after every known fee. Ties fall back to distance, then name.
 */
export function sortBanks<T extends Sortable>(banks: T[], by: SortKey): T[] {
  const fee = (b: T) => (b.feeAmount === null ? Number.POSITIVE_INFINITY : b.feeAmount);
  const main = (a: T, b: T) => (by === 'fee' ? fee(a) - fee(b) : by === 'ssn' ? a.ssnRank - b.ssnRank : 0);
  return [...banks].sort((a, b) => main(a, b) || a.distance - b.distance || a.name.localeCompare(b.name));
}

// ---- The area box takes a neighbourhood or a ZIP code. Never an address. ----

const STREET_WORDS = 'street|st|avenue|ave|road|rd|boulevard|blvd|lane|ln|drive|dr|court|ct|place|pl|way|terrace|parkway|pkwy|square|sq|broadway|highway|hwy|marg|nagar|cross';

/** True when the text reads like a street address: a house number with a street, or a flat or unit number. */
export function looksLikeStreetAddress(text: string): boolean {
  const t = text.trim();
  if (!t) return false;
  const numberThenStreet = new RegExp(`\\b\\d{1,5}[a-z]?\\s*,?\\s+(?:[a-z0-9.'-]+\\s+){0,3}(?:${STREET_WORDS})\\b\\.?`, 'i');
  const flat = /\b(apt|apartment|unit|suite|ste|flat|floor|room|house no|plot|building|bldg)\b\.?\s*(no\.?\s*)?#?\s*\d+[a-z]?\b|#\s*\d+[a-z]?\b/i;
  return numberThenStreet.test(t) || flat.test(t);
}

export const ADDRESS_REFUSAL = 'That looks like a street address. I only need a neighbourhood or a ZIP code, so I did not keep it.';

// ---- Dates on facts ----

export const STALE_AFTER_DAYS = 60;

/** "2027-07-02" becomes "July 2", or "July 2, 2027" with the year. */
export function dayLabel(isoDay: string, withYear = false): string {
  const [y, m, d] = isoDay.split('-').map(Number);
  const base = `${MONTH_NAMES[m - 1]} ${d}`;
  return withYear ? `${base}, ${y}` : base;
}

/** The calendar day in a time zone, as "YYYY-MM-DD". */
export function isoDayIn(date: Date, tz: string): string {
  const p = zonedParts(date, tz);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/** Whole calendar days from the day a fact was checked to today in the student's own time zone. */
export function daysSince(checkedOn: string, now: Date, tz: string): number {
  const [y, m, d] = checkedOn.split('-').map(Number);
  const p = zonedParts(now, tz);
  return Math.round((Date.UTC(p.year, p.month - 1, p.day) - Date.UTC(y, m - 1, d)) / 86_400_000);
}

/** Bank facts go out of date. Anything checked more than 60 days ago "may have changed". */
export function isStale(checkedOn: string, now: Date, tz: string): boolean {
  return daysSince(checkedOn, now, tz) > STALE_AFTER_DAYS;
}

// ---- Reading a branch's own answer about the Social Security number ----

export type SsnAnswer = { answer: 'yes' | 'no'; sentence: string; documents: string[] };

const SSN = '(?:social security(?: number)?|ssn)';
const DOCUMENTS: { re: RegExp; name: string }[] = [
  { re: /\bpassport\b/i, name: 'passport' },
  { re: /\bi-?20\b/i, name: 'I-20' },
  { re: /\bvisa\b/i, name: 'visa' },
  { re: /\bi-?94\b/i, name: 'I-94' },
  { re: /\bstudent id\b/i, name: 'student ID' },
  { re: /\b(admission|enrol?lment) letter\b/i, name: 'admission letter' },
  { re: /\bproof of address\b/i, name: 'proof of address' },
];

function sentencesOf(text: string): string[] {
  return text
    .replace(/\r/g, '')
    .split(/(?<=[.?!])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Finds the sentence about the Social Security number and works out whether an account
 * can be opened without one. Returns null when the message does not say, or says it
 * in a way these rules can't read. Null means the fact stays "Not confirmed".
 */
export function readSsnAnswer(body: string): SsnAnswer | null {
  const all = sentencesOf(body);
  const sentence = all.find((s) => new RegExp(`\\b${SSN}\\b`, 'i').test(s) && !s.includes('?'));
  if (!sentence) return null;
  const refuses = /\b(cannot|can't|can not|unable|not able|not possible|unfortunately|won't be able|will not be able)\b/i.test(sentence);
  const without = new RegExp(`\\b(without|with no|no)\\b[^.]{0,30}\\b${SSN}\\b`, 'i').test(sentence);
  const notNeeded =
    new RegExp(`\\b${SSN}\\b[^.]{0,30}\\b(is not|isn't|not|is no longer) (required|needed|necessary)\\b`, 'i').test(sentence) ||
    new RegExp(`\\b(do not|don't|does not|doesn't|will not|won't) (need|require)\\b[^.]{0,30}\\b${SSN}\\b`, 'i').test(sentence);
  const needed = new RegExp(`\\b(need|needs|require|requires|required|must have|must provide|ask for|asks for)\\b[^.]{0,30}\\b${SSN}\\b`, 'i').test(sentence) || new RegExp(`\\b${SSN}\\b[^.]{0,30}\\b(is|are) (required|needed|necessary|mandatory)\\b`, 'i').test(sentence);

  let answer: 'yes' | 'no' | null = null;
  if (notNeeded) answer = 'yes';
  else if (without) answer = refuses ? 'no' : 'yes';
  else if (needed) answer = 'no';
  if (!answer) return null;

  // Documents the same message tells the student to bring.
  const documents: string[] = [];
  if (answer === 'yes') {
    for (const s of all) {
      if (!/\b(bring|with|need|require|show|present|carry)\b/i.test(s)) continue;
      for (const d of DOCUMENTS) if (d.re.test(s) && !documents.includes(d.name)) documents.push(d.name);
    }
  }
  return { answer, sentence, documents };
}

function joinWords(words: string[]): string {
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/** The short value shown on the card: "Yes, with passport and I-20" or "No, they ask for one". */
export function ssnValue(a: SsnAnswer): string {
  if (a.answer === 'no') return 'No, they ask for one';
  return a.documents.length > 0 ? `Yes, with ${joinWords(a.documents)}` : 'Yes';
}

// ---- "Ask them tonight": one tap starts a handoff ----

export type BankFactKey = 'monthly_fee' | 'ssn' | 'id_accepted' | 'open_before_arrival' | 'minimum_balance' | 'incoming_transfer';

const ASK: Record<BankFactKey, string> = {
  ssn: 'open a student account without a Social Security number',
  monthly_fee: 'have a student account without a monthly fee',
  id_accepted: 'open a student account with my passport and I-20',
  open_before_arrival: 'open a student account before I arrive in the US',
  minimum_balance: 'keep a student account open without a minimum balance',
  incoming_transfer: 'receive money from abroad without paying a fee',
};

/** A plain question for the bank, in the student's voice. */
export function askGoal(bankName: string, key: BankFactKey): string {
  return `Ask ${bankName} if I can ${ASK[key]}.`;
}

export function askHref(bankName: string, key: BankFactKey): string {
  return `/handoff?playbook=bank&goal=${encodeURIComponent(askGoal(bankName, key))}`;
}

// ---- Student reports ----

export type ReportView = { id: string; day: string; school: string; branch: string; documents: string; accepted: 'yes' | 'no' | 'partly'; howLong: string; surprise: string };

export const MIN_REPORTS_FOR_A_SUMMARY = 5;

export type ReportSummary = {
  count: number;
  /** "No student reports yet.", "1 student report.", "3 student reports." */
  line: string;
  /** Every report's day, oldest first. Shown every time. */
  days: string[];
  /** Below five reports each one is shown on its own and nothing is added up. */
  mode: 'none' | 'individual' | 'summary';
  /** Only from five reports up: how many said the documents were accepted. */
  accepted: { yes: number; of: number } | null;
  reports: ReportView[];
};

export function reportLine(count: number): string {
  if (count === 0) return 'No student reports yet.';
  return count === 1 ? '1 student report.' : `${count} student reports.`;
}

export function summariseReports(reports: ReportView[]): ReportSummary {
  const count = reports.length;
  const enough = count >= MIN_REPORTS_FOR_A_SUMMARY;
  return {
    count,
    line: reportLine(count),
    days: reports.map((r) => r.day),
    mode: count === 0 ? 'none' : enough ? 'summary' : 'individual',
    accepted: enough ? { yes: reports.filter((r) => r.accepted === 'yes').length, of: count } : null,
    reports,
  };
}
