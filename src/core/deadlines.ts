// Deadlines: turning what an email says into an exact moment. Plain code, no AI.
//
// The reader reports the date as written. This file does every conversion and
// refuses to guess: a missing year, time or zone, a date that can be read two
// ways, a time that does not exist on the night the clocks change or happens
// twice: each becomes a question for the student, never an assumption.
import type { Found, RelativeRule, Ymd } from '@/adapters/deadlines';
import {
  addLocalDays,
  formatDayTime,
  formatMonthDay,
  formatTimeShort,
  formatWeekday,
  isValidTimeZone,
  MONTH_NAMES,
  offsetMinutes,
  openMinutesBetween,
  WEEKDAY_NAMES,
  zonedParts,
  zonedToUtc,
  zoneCity,
  type LocalDateTime,
  type OfficeHours,
} from './time';

export type Need =
  /** "03/04": is that 3 April or 4 March? */
  | 'order'
  /** "by Friday": when was the email sent? */
  | 'sent_date'
  /** "next Friday" or "end of the week": which day exactly? */
  | 'which_day'
  | 'year'
  /** The email names a weekday that does not match the date in that year. */
  | 'weekday_mismatch'
  | 'time'
  /** "midnight": the start of that day or the end of it? */
  | 'midnight'
  | 'zone'
  /** "EST" on a summer date: winter time as written, or the local clock time? */
  | 'zone_season'
  /** The clocks go forward that night and this time never happens. */
  | 'no_such_time'
  /** The clocks go back that night and this time happens twice. */
  | 'happens_twice'
  /** The day does not exist (30 February). */
  | 'no_such_day';

/** What the student has told us. Each field answers one question. Nothing here is ever filled in by code. */
export type Answers = {
  order?: 'day_first' | 'month_first';
  sentOn?: Ymd;
  /** Which of the candidate days, when there is more than one. */
  pick?: number;
  year?: number;
  /** The student has seen that the weekday and the date disagree, and says the date is right. */
  dateIsRight?: boolean;
  hour?: number;
  minute?: number;
  midnight?: 'start' | 'end';
  zone?: string;
  /** For "EST" on a summer date. */
  season?: 'as_written' | 'local_clock';
  twice?: 'first' | 'second';
};

export type Resolved = {
  /** Empty when everything is settled and dueAt is set. */
  needs: Need[];
  /** For 'which_day': the days it could be. */
  days: Ymd[];
  /** The wall-clock time in the deadline's own zone, once the date and time are settled. */
  local: LocalDateTime | null;
  zone: string | null;
  dueAt: Date | null;
  /** For 'weekday_mismatch': "16 July 2026 is a Thursday. The email says Friday." */
  mismatch: string | null;
};

function exists(d: Ymd): boolean {
  const u = new Date(Date.UTC(d.year, d.month - 1, d.day));
  return u.getUTCFullYear() === d.year && u.getUTCMonth() === d.month - 1 && u.getUTCDate() === d.day;
}

function weekdayOf(d: Ymd): number {
  return new Date(Date.UTC(d.year, d.month - 1, d.day)).getUTCDay();
}

function plus(d: Ymd, days: number): Ymd {
  const n = addLocalDays(d, days);
  return { year: n.year, month: n.month, day: n.day };
}

/** The days a relative phrase could mean, counted from the day the email was sent. */
export function relativeDays(rule: RelativeRule, sentOn: Ymd): Ymd[] {
  switch (rule.type) {
    case 'today':
      return [sentOn];
    case 'tomorrow':
      return [plus(sentOn, 1)];
    case 'weeks':
      return [plus(sentOn, rule.count * 7)];
    case 'days': {
      if (!rule.business) return [plus(sentOn, rule.count)];
      let d = sentOn;
      let left = rule.count;
      while (left > 0) {
        d = plus(d, 1);
        if (weekdayOf(d) !== 0 && weekdayOf(d) !== 6) left -= 1;
      }
      return [d];
    }
    case 'end_of_month':
      return [{ year: sentOn.year, month: sentOn.month, day: new Date(Date.UTC(sentOn.year, sentOn.month, 0)).getUTCDate() }];
    case 'end_of_week': {
      // People mean Friday or Sunday. Both are offered. Neither is assumed.
      const toFriday = (5 - weekdayOf(sentOn) + 7) % 7;
      const toSunday = (7 - weekdayOf(sentOn)) % 7;
      const out = [plus(sentOn, toFriday), plus(sentOn, toSunday)];
      return out[0].day === out[1].day && out[0].month === out[1].month ? [out[0]] : out.sort((a, b) => Date.UTC(a.year, a.month - 1, a.day) - Date.UTC(b.year, b.month - 1, b.day));
    }
    case 'weekday': {
      const ahead = (rule.weekday - weekdayOf(sentOn) + 7) % 7;
      // Sent on that very weekday: "by Friday" could be today or a week from today.
      if (ahead === 0) return [sentOn, plus(sentOn, 7)];
      // "Next Friday" is said both for the coming Friday and for the one after.
      if (rule.which === 'next') return [plus(sentOn, ahead), plus(sentOn, ahead + 7)];
      return [plus(sentOn, ahead)];
    }
  }
}

/** The smaller and larger offsets a zone uses in a year: winter (standard) time and summer (daylight) time. */
function seasons(zone: string, year: number): { standard: number; daylight: number } {
  const a = offsetMinutes(new Date(Date.UTC(year, 0, 15, 12)), zone);
  const b = offsetMinutes(new Date(Date.UTC(year, 6, 15, 12)), zone);
  return { standard: Math.min(a, b), daylight: Math.max(a, b) };
}

/**
 * Works out the exact moment, or says what still has to be asked.
 * It never fills a gap itself: every missing piece is returned in `needs`.
 */
export function resolveDeadline(found: Found, answers: Answers = {}): Resolved {
  const out: Resolved = { needs: [], days: [], local: null, zone: null, dueAt: null, mismatch: null };
  const d = found.date;

  // ---- the day ----
  let day: Ymd | null = null;
  if (d.kind === 'relative') {
    const sentOn = found.sentOn ?? answers.sentOn ?? null;
    if (!sentOn || !exists(sentOn)) out.needs.push('sent_date');
    else {
      out.days = relativeDays(d.rule, sentOn);
      if (out.days.length === 1) day = out.days[0];
      else if (answers.pick !== undefined && out.days[answers.pick]) day = out.days[answers.pick];
      else out.needs.push('which_day');
    }
  } else {
    let dayOfMonth: number | null = null;
    let month: number | null = null;
    if (d.kind === 'calendar') {
      dayOfMonth = d.day;
      month = d.month;
    } else if (answers.order === 'day_first') {
      dayOfMonth = d.first;
      month = d.second;
    } else if (answers.order === 'month_first') {
      dayOfMonth = d.second;
      month = d.first;
    } else out.needs.push('order');
    const year = d.year ?? answers.year ?? null;
    if (year === null || !Number.isInteger(year) || year < 2000 || year > 2100) out.needs.push('year');
    if (dayOfMonth !== null && month !== null && year !== null && !out.needs.includes('year')) {
      const candidate = { year, month, day: dayOfMonth };
      if (!exists(candidate)) out.needs.push('no_such_day');
      else {
        day = candidate;
        if (d.weekday !== null && weekdayOf(candidate) !== d.weekday) {
          out.mismatch = `${dayOfMonth} ${MONTH_NAMES[month - 1]} ${year} is a ${WEEKDAY_NAMES[weekdayOf(candidate)]}. The email says ${WEEKDAY_NAMES[d.weekday]}.`;
          if (!answers.dateIsRight) out.needs.push('weekday_mismatch');
        }
      }
    }
  }

  // ---- the time ----
  let hour: number | null = null;
  let minute = 0;
  const t = found.time;
  if (t?.kind === 'clock') {
    hour = t.hour;
    minute = t.minute;
  } else if (t?.kind === 'midnight') {
    if (answers.midnight === 'start') hour = 0;
    else if (answers.midnight === 'end') {
      // Midnight at the end of the 16th is the first moment of the 17th.
      hour = 0;
      if (day) day = plus(day, 1);
    } else out.needs.push('midnight');
  } else if (answers.hour !== undefined && Number.isInteger(answers.hour) && answers.hour >= 0 && answers.hour <= 23) {
    hour = answers.hour;
    minute = answers.minute !== undefined && Number.isInteger(answers.minute) && answers.minute >= 0 && answers.minute <= 59 ? answers.minute : 0;
  } else out.needs.push('time');

  // ---- the zone ----
  const zone = found.zone?.iana ?? answers.zone ?? null;
  if (!zone || !isValidTimeZone(zone)) out.needs.push('zone');
  else out.zone = zone;

  if (!day || hour === null) return out;
  out.local = { ...day, hour, minute };
  if (!out.zone) return out;

  // "EST" means winter time. On a summer date that is an hour away from the clock on the wall there.
  const season = found.zone?.iana ? found.zone.season : null;
  if (season) {
    const s = seasons(out.zone, day.year);
    const named = season === 'standard' ? s.standard : s.daylight;
    const actual = offsetMinutes(new Date(Date.UTC(day.year, day.month - 1, day.day, 12)), out.zone);
    if (s.standard !== s.daylight && named !== actual) {
      if (answers.season === 'as_written') {
        out.dueAt = new Date(Date.UTC(day.year, day.month - 1, day.day, hour, minute) - named * 60_000);
        return out;
      }
      if (answers.season !== 'local_clock') {
        out.needs.push('zone_season');
        return out;
      }
    }
  }

  const r = zonedToUtc(out.local, out.zone);
  if (r.kind === 'gap') {
    out.needs.push('no_such_time');
    return out;
  }
  if (r.kind === 'ambiguous') {
    if (!answers.twice) {
      out.needs.push('happens_twice');
      return out;
    }
    const later = new Date(r.date.getTime() + (offsetMinutes(r.date, out.zone) - offsetMinutes(new Date(r.date.getTime() + 3 * 3_600_000), out.zone)) * 60_000);
    out.dueAt = answers.twice === 'first' ? r.date : later;
    return out;
  }
  out.dueAt = r.date;
  return out;
}

/** The name to show for a zone: the student's own words for their two places, the city otherwise. */
export function zoneLabel(tz: string, student: { home_tz: string; home_city: string; their_tz: string; their_city: string }): string {
  if (tz === student.their_tz) return student.their_city;
  if (tz === student.home_tz) return student.home_city;
  if (tz === 'UTC') return 'UTC';
  return zoneCity(tz);
}

/** "Friday 5 PM New York = Saturday 2:30 AM Mumbai". When both are the same zone, it is said once. */
export function inBothZones(dueAt: Date, sourceTz: string, student: { home_tz: string; home_city: string; their_tz: string; their_city: string }): string {
  const here = `${formatDayTime(dueAt, student.home_tz)} ${student.home_city}`;
  if (sourceTz === student.home_tz) return here;
  return `${formatDayTime(dueAt, sourceTz)} ${zoneLabel(sourceTz, student)} = ${here}`;
}

/** "Friday, July 16" in the deadline's own zone. */
export function dayLine(dueAt: Date, tz: string): string {
  const p = zonedParts(dueAt, tz);
  return `${formatWeekday(dueAt, tz)}, ${formatMonthDay(dueAt, tz)}, ${p.year}`;
}

/** The date as the email wrote it, in plain words: "Friday, July 16, 5 PM ET". */
export function asWritten(found: Found): string {
  const time = found.time ? `, ${found.time.words}` : '';
  const zone = found.zone ? ` ${found.zone.said}` : '';
  return `${found.dateWords}${time}${zone}`;
}

export type Advice = { askTonight: boolean; line: string };

/**
 * Works backwards from a deadline that needs an answer from someone first:
 * how much of their working time is left, and is a weekend in the way?
 */
export function workBackwards(now: Date, dueAt: Date, hours: OfficeHours, who: string): Advice {
  if (dueAt <= now) return { askTonight: false, line: 'This date has already passed.' };
  const left = openMinutesBetween(now, dueAt, hours);
  const day = 86_400_000;
  let weekend = false;
  for (let t = now.getTime(); t < dueAt.getTime(); t += day) {
    const wd = zonedParts(new Date(t), hours.tz).weekday;
    if (!hours.days.includes(wd)) weekend = true;
  }
  const lastDay = zonedParts(dueAt, hours.tz).weekday;
  if (!hours.days.includes(lastDay)) weekend = true;
  if (left === 0) return { askTonight: true, line: `This needs an answer from the ${who} first, and they will not be open again before it is due. Ask tonight anyway, and say it is urgent.` };
  const workDay = 8 * 60;
  if (left <= 2 * workDay) {
    return { askTonight: true, line: `This needs an answer from the ${who} first${weekend ? ", and they're closed at the weekend" : ''}. Ask tonight.` };
  }
  const days = Math.floor(left / workDay);
  return { askTonight: false, line: `This needs an answer from the ${who} first. They have about ${days} working days to reply${weekend ? ', not counting weekends' : ''}.` };
}

/** Years in which a written day and month fall on the written weekday. A hint for the student, never an answer. */
export function yearsThatFit(found: Found, around: number): number[] {
  const d = found.date;
  if (d.kind !== 'calendar' || d.year !== null) return [];
  const years = [around - 1, around, around + 1, around + 2].filter((y) => exists({ year: y, month: d.month, day: d.day }));
  if (d.weekday === null) return years.filter((y) => y >= around);
  return years.filter((y) => weekdayOf({ year: y, month: d.month, day: d.day }) === d.weekday);
}

/** One plain question for each thing that is still missing. */
export const QUESTION: Record<Need, string> = {
  order: 'This date can be read two ways. Which is it?',
  sent_date: 'The email does not give a calendar date. What day was it sent?',
  which_day: 'Which day do they mean?',
  year: 'The email does not say the year. Which year?',
  weekday_mismatch: 'The weekday and the date do not agree. Check the email.',
  time: 'The email does not give a clock time. What time is it due?',
  midnight: '"Midnight" can mean the start of that day or the end of it. Which?',
  zone: 'The email does not say which time zone. Which one?',
  zone_season: 'The email names winter time, but the clocks there are on summer time that day. Which did they mean?',
  no_such_time: 'The clocks go forward that night, so this time does not exist there. Check the time with them.',
  happens_twice: 'The clocks go back that night, so this time happens twice there. Which one?',
  no_such_day: 'That day does not exist. Check the date in the email.',
};

export function describeDay(d: Ymd): string {
  return `${WEEKDAY_NAMES[weekdayOf(d)]}, ${MONTH_NAMES[d.month - 1]} ${d.day}, ${d.year}`;
}

export function describeLocal(l: LocalDateTime): string {
  const at = new Date(Date.UTC(l.year, l.month - 1, l.day, l.hour, l.minute));
  return `${describeDay(l)}, ${formatTimeShort(at, 'UTC')}`;
}
