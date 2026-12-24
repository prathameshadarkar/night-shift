// The holding note. Written by code from a fixed template, never by the model.
// "Asha is asleep in Mumbai and will answer by 9 AM tomorrow your time. Sent by her assistant."
import { formatTimeShort, isoDate, WEEKDAY_NAMES, zonedParts } from '../time';

export type HoldingInput = {
  firstName: string;
  /** The student's city, or null to say "offline right now" instead of "asleep in ...". */
  asleepIn: string | null;
  /** "her", "his" or "their", as the student chose. */
  possessive: string;
  /** e.g. "9 AM tomorrow", from answerByPhrase(). */
  answerBy: string;
};

export function holdingNote(i: HoldingInput): string {
  const where = i.asleepIn ? `asleep in ${i.asleepIn}` : 'offline right now';
  const whose = ['her', 'his', 'their'].includes(i.possessive) ? i.possessive : 'their';
  return `${i.firstName} is ${where} and will answer by ${i.answerBy} your time. Sent by ${whose} assistant.`;
}

/** "9 AM today", "9 AM tomorrow" or "9 AM on Monday", in the other side's time zone. */
export function answerByPhrase(now: Date, answerAt: Date, theirTz: string): string {
  const a = zonedParts(now, theirTz);
  const b = zonedParts(answerAt, theirTz);
  const dayNumber = (p: { year: number; month: number; day: number }) => Math.round(Date.parse(`${isoDate(p)}T00:00:00Z`) / 86_400_000);
  const diff = dayNumber(b) - dayNumber(a);
  const day = diff <= 0 ? 'today' : diff === 1 ? 'tomorrow' : `on ${WEEKDAY_NAMES[b.weekday]}`;
  return `${formatTimeShort(answerAt, theirTz)} ${day}`;
}

/** The same idea on a friend link page, where the answer comes back on the page. */
export function linkHoldingNote(firstName: string): string {
  return `I can't answer that for ${firstName}, so I've saved your message. ${firstName} will reply here after waking up.`;
}

export function isLinkHoldingNote(body: string, firstName: string): boolean {
  return !!firstName.trim() && body.trim() === linkHoldingNote(firstName.trim());
}

function escapeRe(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** True only for the exact template above. The policy checker uses this, so nothing else can pass as a holding note. */
export function isHoldingNote(body: string, firstName: string): boolean {
  const name = escapeRe(firstName.trim());
  if (!name) return false;
  const weekday = `(${WEEKDAY_NAMES.join('|')})`;
  const re = new RegExp(`^${name} is (asleep in [\\p{L} .'-]{2,40}|offline right now) and will answer by \\d{1,2}(:\\d{2})? (AM|PM) (today|tomorrow|on ${weekday}) your time\\. Sent by (her|his|their) assistant\\.$`, 'u');
  return re.test(body.trim());
}
