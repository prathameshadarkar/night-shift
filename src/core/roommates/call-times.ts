// Call times that suit two time zones. Plain code, no AI.
import { formatDayTime, zonedParts } from '../time';

export type CallWindow = { from: number; to: number };

/** Waking hours used when nobody has said otherwise: 9 AM to 9:30 PM, both sides. */
export const WAKING: CallWindow = { from: 9 * 60, to: 21 * 60 + 30 };

function minuteOfDay(at: Date, tz: string): number {
  const p = zonedParts(at, tz);
  return p.hour * 60 + p.minute;
}

function localDay(at: Date, tz: string): string {
  const p = zonedParts(at, tz);
  return `${p.year}-${p.month}-${p.day}`;
}

/**
 * Up to `count` half-hour slots, on different days for the first person, where both
 * people are inside waking hours. Starts at least `noticeHours` from now, so nobody
 * is asked to talk while the student is still asleep.
 */
export function suggestCallTimes(now: Date, tzA: string, tzB: string, opts: { count?: number; days?: number; noticeHours?: number; window?: CallWindow } = {}): Date[] {
  const count = opts.count ?? 3;
  const days = opts.days ?? 5;
  const window = opts.window ?? WAKING;
  const half = 30 * 60_000;
  const first = Math.ceil((now.getTime() + (opts.noticeHours ?? 12) * 3_600_000) / half) * half;
  const end = first + days * 86_400_000;
  // The time of day both would probably like best: early evening for the first person.
  const ideal = 19 * 60;
  const best = new Map<string, { at: Date; cost: number }>();
  for (let t = first; t <= end; t += half) {
    const at = new Date(t);
    const a = minuteOfDay(at, tzA);
    const b = minuteOfDay(at, tzB);
    if (a < window.from || a > window.to || b < window.from || b > window.to) continue;
    const day = localDay(at, tzA);
    const cost = Math.abs(a - ideal) + Math.abs(b - ideal) / 2;
    const seen = best.get(day);
    if (!seen || cost < seen.cost) best.set(day, { at, cost });
  }
  return [...best.values()]
    .map((x) => x.at)
    .sort((x, y) => x.getTime() - y.getTime())
    .slice(0, count);
}

/** "Saturday 7:30 PM" in one zone. */
export function callTimeLabel(at: Date, tz: string): string {
  return formatDayTime(at, tz);
}
