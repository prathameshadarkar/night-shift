// Detectors used by the policy checker. Plain code, no AI.
// Each one errs on the side of blocking: a false alarm costs a holding note,
// a miss could share something that can't be taken back.

// ---- Text helpers ----

/** Lower case, with every run of punctuation or spaces turned into one space. */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Letters and digits only. "N-0000 0000" and "n00000000" become the same thing. */
export function compact(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[^a-z0-9]+/g, '');
}

const TOO_COMMON = new Set(['yes', 'no', 'none', 'n a', 'na', 'ok', 'okay', 'true', 'false', 'maybe', 'any', 'all', 'the', 'and']);

/** Values this short or this ordinary can't be told apart from normal words, so they are not scanned for. */
export function isScannable(value: string): boolean {
  const n = normalize(value);
  if (n.length < 4) return false;
  if (TOO_COMMON.has(n)) return false;
  return true;
}

/** True when the text contains the value, allowing for different spacing, case and punctuation. */
export function containsValue(text: string, value: string): boolean {
  const nv = normalize(value);
  if (!nv) return false;
  if (` ${normalize(text)} `.includes(` ${nv} `)) return true;
  const cv = compact(value);
  // Number-like values ("N00000000", "+91 98200 00000") are also matched with all separators removed.
  if (cv.length >= 5 && /\d/.test(cv) && compact(text).includes(cv)) return true;
  return false;
}

/**
 * True when the text contains the phrase as whole words. A phrase ending in "*"
 * matches any word that starts that way: "cancel*" matches "cancelled".
 */
export function hasPhrase(text: string, phrase: string): boolean {
  const prefix = phrase.trim().endsWith('*');
  const p = normalize(phrase.replace(/\*+\s*$/, ''));
  if (!p) return false;
  const n = ` ${normalize(text)} `;
  return prefix ? n.includes(` ${p}`) : n.includes(` ${p} `);
}

/**
 * True when the text contains the value somewhere other than inside an approved value.
 * "August" (a move-in month that was not approved) is not a leak inside "August 10" (an approved
 * arrival date), but it is a leak in "she moves in August".
 */
export function containsOutside(text: string, value: string, approved: string[]): boolean {
  const nv = normalize(value);
  if (!nv) return false;
  let rest = ` ${normalize(text)} `;
  const masks = approved
    .map(normalize)
    .filter((a) => a && a !== nv ? a.length >= nv.length : !!a)
    .sort((x, y) => y.length - x.length);
  for (const a of masks) rest = rest.split(` ${a} `).join(' \u0000 ');
  if (rest.includes(` ${nv} `)) return true;
  const cv = compact(value);
  return cv.length >= 5 && /\d/.test(cv) && rest.split('\u0000').some((part) => compact(part).includes(cv));
}

// ---- Locked data: never leaves, whatever the limits say ----

export type PatternHit = { id: string; label: string };

function luhnValid(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

function hasCardNumber(text: string): boolean {
  const runs = text.match(/\d(?:[ -]?\d){12,18}/g) ?? [];
  return runs.some((r) => {
    const digits = r.replace(/[^0-9]/g, '');
    return digits.length >= 13 && digits.length <= 19 && !/^(\d)\1+$/.test(digits) && luhnValid(digits);
  });
}

const LOCKED_RULES: { id: string; label: string; test: (text: string) => boolean }[] = [
  {
    id: 'passport_number',
    label: 'a passport number',
    test: (t) => /passport[^.\n]{0,40}?\b[A-Z0-9]*\d[A-Z0-9]{5,}\b/i.test(t) || /\b[A-PR-WY][1-9]\d ?\d{4}[1-9]\b/.test(t),
  },
  { id: 'us_ssn', label: 'a Social Security number', test: (t) => /\b\d{3}-\d{2}-\d{4}\b/.test(t) || /\b(ssn|social security)[^.\n]{0,30}?\d{4,}/i.test(t) },
  { id: 'aadhaar', label: 'an Aadhaar number', test: (t) => /\b\d{4}[ -]\d{4}[ -]\d{4}\b/.test(t) || /aadhaa?r[^.\n]{0,30}?\d{4,}/i.test(t) },
  { id: 'pan', label: 'a PAN number', test: (t) => /\b[A-Z]{5}\d{4}[A-Z]\b/.test(t) },
  { id: 'sevis', label: 'a SEVIS or visa number', test: (t) => /\bN\d{10}\b/.test(t) || /\b(visa|sevis|i-20|ds-160)\s*(id|no\.?|number|#)[^.\n]{0,20}?[A-Z0-9]*\d[A-Z0-9]{4,}/i.test(t) },
  { id: 'card_number', label: 'a payment card number', test: hasCardNumber },
  { id: 'card_security', label: 'card security details', test: (t) => /\b(cvv|cvc|security code)\b[^.\n]{0,15}?\d{3,4}\b/i.test(t) },
  {
    id: 'bank_account',
    label: 'bank account details',
    test: (t) =>
      /\b(account|acct|a\/c|routing|ifsc|swift|iban|sort code)\s*(no\.?|number|code|#)?\s*(is|:|=)?\s*[A-Z0-9-]*\d[A-Z0-9-]{4,}/i.test(t) || /\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/.test(t),
  },
  {
    id: 'government_id',
    label: 'a government ID number',
    test: (t) => /\b(driver'?s? licen[cs]e|national id|voter id|tax id|itin)\s*(no\.?|number|#)?\s*(is|:|=)?\s*[A-Z0-9-]*\d[A-Z0-9-]{4,}/i.test(t),
  },
  {
    id: 'document_scan',
    label: 'a scan or photo of an ID document',
    test: (t) =>
      /\b(attach(ed|ing)?|enclos(ed|ing)|here (is|are)|sending( you)?|i('ve| have) sent|please find)\b[^.\n]{0,60}\b(passport|visa|i-20|id card|bank statement|birth certificate|aadhaa?r|licen[cs]e)\b/i.test(t),
  },
];

export function findLockedData(text: string): PatternHit[] {
  return LOCKED_RULES.filter((r) => r.test(text)).map((r) => ({ id: r.id, label: r.label }));
}

// ---- Commitments the agent may never make ----

const FORBIDDEN_COMMITMENTS: { id: string; label: string; re: RegExp }[] = [
  {
    id: 'pay',
    label: 'agrees to pay or send money',
    re: /\b(will|'ll|can|shall|agree[sd]? to|happy to|going to|ready to|able to)\s+(pay|send\s+(you\s+)?(the\s+|a\s+|my\s+|her\s+)?(money|payment|deposit|fee|funds)|transfer|wire|make\s+(the|a)\s+(payment|deposit))\b/i,
  },
  { id: 'paid', label: 'says money has been sent', re: /\b(payment|deposit|fee|money|transfer)\s+(has been|have been|was|is|is being)\s+(sent|paid|made|transferred|wired)\b/i },
  { id: 'paid2', label: 'says money has been sent', re: /\b(i|we|she|he|they)\s+(have\s+|has\s+|just\s+)?(paid|sent the (money|payment|deposit)|transferred|wired)\b/i },
  { id: 'card', label: 'offers card or payment details', re: /\b(here (is|are)|sharing|sending)\s+(my|her|his|their|the)\s+(card|payment|bank)\b/i },
  { id: 'sign', label: 'agrees to sign', re: /\b(will|'ll|agree[sd]? to|happy to|going to|ready to)\s+sign\b|\b(i|we|she|he|they)\s+(have\s+|has\s+)?signed\b|\bconsider (it|this) signed\b/i },
  {
    id: 'accept_offer',
    label: 'accepts an offer, lease or contract',
    re: /\b(accept|accepts|accepting|accepted|agree to|agrees to|agreed to|commit to|commits to)\s+(the|your|this|that|these|those)\s+(offer|lease|contract|terms|position|job|admission|agreement|room|apartment|plan|policy)\b|\bwe have a deal\b|\bit'?s a deal\b/i,
  },
  { id: 'buy', label: 'agrees to buy or subscribe', re: /\b(will|'ll|agree[sd]? to|happy to|going to|would like to|want to)\s+(buy|purchase|subscribe|sign up for|enrol in|enroll in|order)\b/i },
];

export function findForbiddenCommitments(text: string): PatternHit[] {
  return FORBIDDEN_COMMITMENTS.filter((r) => r.re.test(text)).map((r) => ({ id: r.id, label: r.label }));
}

// ---- Words that mean "yes, agreed" ----

const ACCEPTANCE: RegExp[] = [
  /\b(yes|agreed|confirmed|deal)\b\s*[,.!]/i,
  /\b(that|this|it|either|both)\s+(works|work|is fine|is ok|is okay|is good|is great|sounds good|suits)\b/i,
  /\b(works|is fine|is ok|is okay|suits)\s+(for|with)\s+(me|her|him|them|us|asha)\b/i,
  /\b(i|we|she|he|they)\s*(can|will|'ll|would like to|'d like to)?\s*(confirm|agree|take|accept|book|go with|choose|pick)\b/i,
  /\bplease\s+(go ahead|book|confirm|proceed|reserve|schedule)\b/i,
  /\bgo ahead\b/i,
  /\b(count|sign)\s+(me|her|him|us|them)\s+(in|up)\b/i,
];

/** True when the text reads as agreeing to something. */
export function soundsLikeAgreement(text: string): boolean {
  return ACCEPTANCE.some((re) => re.test(text));
}

// ---- Advice the agent may never give ----

const ADVICE: { id: string; label: string; re: RegExp }[] = [
  { id: 'immigration', label: 'immigration advice', re: /\b(you|she|he|they)\s+(should|must|need to|ought to|can safely)\s+(apply for|file|renew|extend|overstay|work on|travel on|enter on)\b[^.\n]{0,40}\b(visa|status|i-20|opt|cpt|green card|esta)\b/i },
  { id: 'immigration2', label: 'a prediction about a visa', re: /\b(visa|application|petition)\s+will\s+(definitely\s+|surely\s+|certainly\s+)?(be\s+)?(approved|denied|rejected|granted|refused)\b/i },
  { id: 'legal', label: 'legal advice', re: /\b(my|our)\s+legal\s+advice\b|\blegally,?\s+(you|she|he|they)\s+(can|should|must|are allowed|is allowed)\b|\byou\s+(should|could)\s+sue\b/i },
  { id: 'medical', label: 'medical advice', re: /\b(you|she|he|they)\s+(should|must|need to)\s+(take|stop taking|skip|get)\b[^.\n]{0,30}\b(medication|medicine|dose|vaccine|shot|antibiotics?|booster)\b|\bmy medical advice\b/i },
  {
    id: 'adequacy',
    label: 'a judgement the office has to make',
    re: /\b(plan|coverage|insurance|policy|vaccines?|records?|documents?)\s+(is|are|will be|should be|would be)\s+(definitely\s+)?(good enough|sufficient|enough|acceptable|compliant|adequate|valid)\b/i,
  },
];

export function findAdvice(text: string): PatternHit[] {
  return ADVICE.filter((r) => r.re.test(text)).map((r) => ({ id: r.id, label: r.label }));
}

// ---- Days, times and amounts mentioned in a message ----

const WEEKDAY_FULL = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const WEEKDAY_ABBR: Record<string, string> = {
  Sun: 'sunday',
  Mon: 'monday',
  Tue: 'tuesday',
  Tues: 'tuesday',
  Wed: 'wednesday',
  Thu: 'thursday',
  Thur: 'thursday',
  Thurs: 'thursday',
  Fri: 'friday',
  Sat: 'saturday',
};
const MONTHS: Record<string, string> = {
  jan: 'january',
  feb: 'february',
  mar: 'march',
  apr: 'april',
  may: 'may',
  jun: 'june',
  jul: 'july',
  aug: 'august',
  sep: 'september',
  sept: 'september',
  oct: 'october',
  nov: 'november',
  dec: 'december',
};
const MONTH_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';

function monthName(raw: string): string {
  const k = raw.toLowerCase().replace(/\./g, '');
  return MONTHS[k.slice(0, 4)] ?? MONTHS[k.slice(0, 3)] ?? k;
}

/** Days named in the text: "monday", "july 19", "tomorrow", "7/19". */
export function dayTokens(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday)s?\b/gi)) out.add(m[1].toLowerCase());
  for (const m of text.matchAll(/\b(Sun|Mon|Tues?|Wed|Thu(?:rs?)?|Fri|Sat)\b(?=[\s.,;:)!?]|$)/g)) {
    const full = WEEKDAY_ABBR[m[1]];
    if (full) out.add(full);
  }
  for (const m of text.matchAll(new RegExp(`\\b${MONTH_RE}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, 'gi'))) out.add(`${monthName(m[1])} ${Number(m[2])}`);
  for (const m of text.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_RE}\\b`, 'gi'))) out.add(`${monthName(m[2])} ${Number(m[1])}`);
  for (const m of text.matchAll(/\b(\d{1,2})\/(\d{1,2})(?:\/\d{2,4})?\b/g)) out.add(`${Number(m[1])}/${Number(m[2])}`);
  for (const m of text.matchAll(/\b(today|tonight|tomorrow|day after tomorrow|next week|this weekend|next month)\b/gi)) out.add(m[1].toLowerCase());
  return [...out];
}

export function isWeekdayName(token: string): boolean {
  return WEEKDAY_FULL.includes(token);
}

/** Times named in the text, as 24-hour "HH:MM". */
export function timeTokens(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/\b(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)(?=[\s.,;:)!?]|$)/gi)) {
    let h = Number(m[1]) % 12;
    if (/^p/i.test(m[3])) h += 12;
    out.add(`${String(h).padStart(2, '0')}:${m[2] ?? '00'}`);
  }
  for (const m of text.matchAll(/(?<![\d:])([01]?\d|2[0-3]):([0-5]\d)(?!\s*(?:a\.?m|p\.?m)|[\d:])/gi)) out.add(`${m[1].padStart(2, '0')}:${m[2]}`);
  if (/\bnoon\b|\bmidday\b/i.test(text)) out.add('12:00');
  if (/\bmidnight\b/i.test(text)) out.add('00:00');
  return [...out];
}

/** Amounts of money named in the text, as plain numbers: "$1,600" gives "1600". */
export function moneyTokens(text: string): string[] {
  const out = new Set<string>();
  const clean = (n: string) => String(Number(n.replace(/,/g, '')));
  for (const m of text.matchAll(/(?:\$|₹|€|£|\b(?:usd|rs\.?|inr|eur|gbp))\s?(\d[\d,]*(?:\.\d+)?)/gi)) out.add(clean(m[1]));
  for (const m of text.matchAll(/\b(\d[\d,]*(?:\.\d+)?)\s?(?:dollars?|usd|rupees?|inr|bucks|euros?|pounds?)\b/gi)) out.add(clean(m[1]));
  return [...out];
}

/**
 * Limits such as "Thursday at 10 AM" or "Friday at 2 PM" are slots: a day and a time that belong together.
 * Returns what is wrong when a message pairs a slot's time with another slot's day, or the other way round.
 */
export function slotPairingProblems(body: string, options: { label: string; match: string[] }[]): string[] {
  const all = options.map((o) => {
    const src = [o.label, ...o.match];
    return { days: new Set(src.flatMap(dayTokens)), times: new Set(src.flatMap(timeTokens)) };
  });
  const slots = all.filter((s) => s.days.size > 0 && s.times.size > 0);
  if (slots.length === 0) return [];
  const freeDays = new Set(all.filter((s) => s.times.size === 0).flatMap((s) => [...s.days]));
  const days = dayTokens(body);
  const times = timeTokens(body);
  const problems: string[] = [];
  for (const t of times) {
    const owners = slots.filter((s) => s.times.has(t));
    if (owners.length > 0 && !owners.some((s) => days.some((d) => s.days.has(d)))) problems.push(`The message uses the time ${t} without the day you approved it for.`);
  }
  for (const d of days) {
    if (freeDays.has(d) || times.length === 0) continue;
    const owners = slots.filter((s) => s.days.has(d));
    if (owners.length > 0 && !owners.some((s) => times.some((t) => s.times.has(t)))) problems.push(`The message puts "${d}" with a time you did not approve for that day.`);
  }
  return problems;
}

// ---- Contact details and links ----

export function contactTokens(text: string): { kind: 'link' | 'email' | 'phone'; value: string }[] {
  const out: { kind: 'link' | 'email' | 'phone'; value: string }[] = [];
  for (const m of text.matchAll(/\bhttps?:\/\/[^\s<>()"']+|\bwww\.[^\s<>()"']+/gi)) out.push({ kind: 'link', value: m[0].replace(/[.,;:!?]+$/, '') });
  for (const m of text.matchAll(/\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g)) out.push({ kind: 'email', value: m[0] });
  for (const m of text.matchAll(/(?<![\w/])\+?\d[\d\s().-]{8,}\d(?![\w/])/g)) {
    const digits = m[0].replace(/[^0-9]/g, '');
    if (digits.length >= 10 && digits.length <= 15) out.push({ kind: 'phone', value: m[0].trim() });
  }
  return out;
}

// ---- The line every agent-written message must carry ----

/** True when the message says it comes from the student's assistant. */
export function hasDisclosure(text: string): boolean {
  return /\bsent by\b[^.\n]{0,60}\bassistant\b/i.test(text) || /\b(i am|i'm|this is)\b[^.\n]{0,40}\bassistant\b/i.test(text);
}

/** True when an agent-written message presents itself as the student. */
export function pretendsToBeStudent(text: string, firstName: string): boolean {
  const name = firstName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (!name) return false;
  const claims = new RegExp(`\\b(i am|i'm|this is|it's|it is)\\s+${name}\\b(?!'s)`, 'i');
  const signOff = new RegExp(`(regards|thanks|thank you|sincerely|best|cheers|yours)[,!.]?\\s*(\\n|\\s)\\s*${name}\\s*[.!]?\\s*$`, 'i');
  return claims.test(text) || signOff.test(text.trim());
}
