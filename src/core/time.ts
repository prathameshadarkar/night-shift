// Time zones, working hours and countdowns. Plain code, no AI.
// Uses the time zone database built into Node (Intl), so daylight saving
// and zones that are not whole hours (India is UTC+5:30) are handled.

export type LocalDateTime = { year: number; month: number; day: number; hour: number; minute: number };
export type ZonedParts = LocalDateTime & { second: number; weekday: number }; // weekday: 0 = Sunday

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'short',
    });
    formatters.set(tz, f);
  }
  return f;
}

export function isValidTimeZone(tz: string): boolean {
  if (!tz) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** The wall-clock reading in a time zone at one instant. */
export function zonedParts(date: Date, tz: string): ZonedParts {
  const map: Record<string, string> = {};
  for (const p of formatter(tz).formatToParts(date)) map[p.type] = p.value;
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour) % 24,
    minute: Number(map.minute),
    second: Number(map.second),
    weekday: WEEKDAY_SHORT.indexOf(map.weekday),
  };
}

/** Minutes ahead of UTC at one instant. India is +330, New York is -240 in summer and -300 in winter. */
export function offsetMinutes(date: Date, tz: string): number {
  const p = zonedParts(date, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const whole = Math.floor(date.getTime() / 1000) * 1000;
  return Math.round((asUtc - whole) / 60_000);
}

function sameLocal(p: ZonedParts, l: LocalDateTime): boolean {
  return p.year === l.year && p.month === l.month && p.day === l.day && p.hour === l.hour && p.minute === l.minute;
}

/**
 * Turns a wall-clock time in a zone into an instant.
 * - "exact": the normal case.
 * - "ambiguous": the clocks went back and this time happened twice. The earlier one is returned.
 * - "gap": the clocks went forward and this time never happened. The instant just after the jump is returned.
 */
export function zonedToUtc(local: LocalDateTime, tz: string): { date: Date; kind: 'exact' | 'ambiguous' | 'gap' } {
  const wall = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute);
  const day = 86_400_000;
  const before = offsetMinutes(new Date(wall - day), tz);
  const offsets = new Set([before, offsetMinutes(new Date(wall), tz), offsetMinutes(new Date(wall + day), tz)]);
  const candidates = [...offsets]
    .map((o) => wall - o * 60_000)
    .filter((t) => sameLocal(zonedParts(new Date(t), tz), local))
    .sort((a, b) => a - b);
  if (candidates.length === 1) return { date: new Date(candidates[0]), kind: 'exact' };
  if (candidates.length > 1) return { date: new Date(candidates[0]), kind: 'ambiguous' };
  return { date: new Date(wall - before * 60_000), kind: 'gap' };
}

/** A calendar date some days after a local date, with the weekday. Pure calendar maths. */
export function addLocalDays(d: { year: number; month: number; day: number }, days: number): { year: number; month: number; day: number; weekday: number } {
  const u = new Date(Date.UTC(d.year, d.month - 1, d.day + days));
  return { year: u.getUTCFullYear(), month: u.getUTCMonth() + 1, day: u.getUTCDate(), weekday: u.getUTCDay() };
}

export function isoDate(d: { year: number; month: number; day: number }): string {
  return `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
}

// ---- Formatting (built by hand so the result never depends on the machine's locale data) ----

export function formatTime(date: Date, tz: string): string {
  const p = zonedParts(date, tz);
  return formatClock(p.hour, p.minute);
}

/** "5 PM" when on the hour, "3:30 AM" otherwise. */
export function formatTimeShort(date: Date, tz: string): string {
  const p = zonedParts(date, tz);
  return p.minute === 0 ? `${p.hour % 12 || 12} ${p.hour < 12 ? 'AM' : 'PM'}` : formatClock(p.hour, p.minute);
}

export function formatClock(hour: number, minute: number): string {
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
}

export function formatWeekday(date: Date, tz: string): string {
  return WEEKDAY_NAMES[zonedParts(date, tz).weekday];
}

export function formatWeekdayShort(date: Date, tz: string): string {
  return WEEKDAY_SHORT[zonedParts(date, tz).weekday];
}

/** "July 19" */
export function formatMonthDay(date: Date, tz: string): string {
  const p = zonedParts(date, tz);
  return `${MONTH_NAMES[p.month - 1]} ${p.day}`;
}

/** "Monday, July 19" */
export function formatLongDay(date: Date, tz: string): string {
  return `${formatWeekday(date, tz)}, ${formatMonthDay(date, tz)}`;
}

/** "Friday 5 PM" */
export function formatDayTime(date: Date, tz: string): string {
  return `${formatWeekday(date, tz)} ${formatTimeShort(date, tz)}`;
}

/** The place name people use for a zone: "Asia/Kolkata" is shown as "Mumbai" only if the student says so; otherwise the last part of the zone name. */
export function zoneCity(tz: string): string {
  const last = tz.split('/').pop() ?? tz;
  return last.replace(/_/g, ' ');
}

// ---- Working hours ----

export type OfficeHours = {
  tz: string;
  /** Weekdays they are open, 0 = Sunday. */
  days: number[];
  /** "09:00" */
  open: string;
  /** "17:00" */
  close: string;
  /** Local dates they are closed, "YYYY-MM-DD". */
  holidays?: string[];
};

function hm(text: string): { hour: number; minute: number } {
  const m = /^(\d{1,2}):(\d{2})$/.exec(text);
  if (!m) throw new Error(`Office hours must look like "09:00", got "${text}"`);
  return { hour: Number(m[1]), minute: Number(m[2]) };
}

function dayWindow(day: { year: number; month: number; day: number; weekday: number }, h: OfficeHours): { open: Date; close: Date } | null {
  if (!h.days.includes(day.weekday)) return null;
  if (h.holidays?.includes(isoDate(day))) return null;
  const o = hm(h.open);
  const c = hm(h.close);
  return {
    open: zonedToUtc({ ...day, hour: o.hour, minute: o.minute }, h.tz).date,
    close: zonedToUtc({ ...day, hour: c.hour, minute: c.minute }, h.tz).date,
  };
}

function windowsFrom(at: Date, h: OfficeHours, daysAhead: number): { open: Date; close: Date }[] {
  const today = zonedParts(at, h.tz);
  const out: { open: Date; close: Date }[] = [];
  for (let i = 0; i <= daysAhead; i++) {
    const w = dayWindow(addLocalDays(today, i), h);
    if (w) out.push(w);
  }
  return out;
}

export function isOpen(at: Date, h: OfficeHours): boolean {
  const today = zonedParts(at, h.tz);
  const w = dayWindow(addLocalDays(today, 0), h);
  return !!w && at >= w.open && at < w.close;
}

/** Now if they are open, otherwise the next moment they open. Looks up to 30 days ahead. */
export function nextOpen(at: Date, h: OfficeHours): Date {
  for (const w of windowsFrom(at, h, 30)) {
    if (at < w.close) return at > w.open ? at : w.open;
  }
  throw new Error('No opening time found in the next 30 days');
}

/** Minutes until they close today. 0 when they are closed. */
export function minutesUntilClose(at: Date, h: OfficeHours): number {
  const today = zonedParts(at, h.tz);
  const w = dayWindow(addLocalDays(today, 0), h);
  if (!w || at < w.open || at >= w.close) return 0;
  return Math.floor((w.close.getTime() - at.getTime()) / 60_000);
}

/** Working minutes between two instants. Used to work out whether an office has had time to answer. */
export function openMinutesBetween(from: Date, to: Date, h: OfficeHours): number {
  if (to <= from) return 0;
  const days = Math.ceil((to.getTime() - from.getTime()) / 86_400_000) + 1;
  let total = 0;
  for (const w of windowsFrom(from, h, days)) {
    const start = Math.max(w.open.getTime(), from.getTime());
    const end = Math.min(w.close.getTime(), to.getTime());
    if (end > start) total += end - start;
  }
  return Math.floor(total / 60_000);
}

// ---- Countdowns ----

/** "in 2 days", "in 3 hours", "in 20 minutes", "2 hours ago" */
export function countdown(from: Date, to: Date): string {
  const diff = to.getTime() - from.getTime();
  const abs = Math.abs(diff);
  const mins = Math.round(abs / 60_000);
  let text: string;
  if (mins < 60) text = `${mins} minute${mins === 1 ? '' : 's'}`;
  else if (mins < 48 * 60) {
    const hours = Math.round(mins / 60);
    text = `${hours} hour${hours === 1 ? '' : 's'}`;
  } else {
    const d = Math.round(mins / 1440);
    text = `${d} days`;
  }
  return diff >= 0 ? `in ${text}` : `${text} ago`;
}

/** One instant shown in two zones: "Friday 5 PM New York = Saturday 2:30 AM Mumbai". */
export function bothZones(date: Date, a: { tz: string; city: string }, b: { tz: string; city: string }): string {
  return `${formatDayTime(date, a.tz)} ${a.city} = ${formatDayTime(date, b.tz)} ${b.city}`;
}
