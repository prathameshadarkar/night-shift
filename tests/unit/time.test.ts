import { describe, expect, it } from 'vitest';
import { TestClock } from '@/core/clock';
import {
  bothZones,
  countdown,
  formatDayTime,
  formatLongDay,
  formatTime,
  formatWeekday,
  isOpen,
  isValidTimeZone,
  minutesUntilClose,
  nextOpen,
  offsetMinutes,
  openMinutesBetween,
  zonedParts,
  zonedToUtc,
  type OfficeHours,
} from '@/core/time';

const NY = 'America/New_York';
const MUMBAI = 'Asia/Kolkata';

describe('test clock', () => {
  it('starts where it is told and only moves when told', () => {
    const clock = new TestClock('2027-07-15T16:00:00Z');
    expect(clock.now().toISOString()).toBe('2027-07-15T16:00:00.000Z');
    expect(clock.now().toISOString()).toBe('2027-07-15T16:00:00.000Z');
  });

  it('runs a whole night in no time', () => {
    const clock = new TestClock('2027-07-15T16:00:00Z'); // 9:30 PM Thursday in Mumbai
    clock.advanceMinutes(9.5 * 60);
    expect(formatTime(clock.now(), MUMBAI)).toBe('7:00 AM');
    expect(formatWeekday(clock.now(), MUMBAI)).toBe('Friday');
  });

  it('never runs backwards', () => {
    const clock = new TestClock('2027-07-15T16:00:00Z');
    expect(() => clock.set('2027-07-15T15:59:00Z')).toThrow(/backwards/);
    expect(() => clock.advanceMinutes(-1)).toThrow();
    clock.set('2027-07-15T16:30:00Z');
    expect(clock.now().toISOString()).toBe('2027-07-15T16:30:00.000Z');
  });

  it('rejects a time that is not a time', () => {
    expect(() => new TestClock('not a date')).toThrow(/not a valid time/);
  });
});

describe('time zones', () => {
  it('shows the same instant in New York and Mumbai, as on the handoff screen', () => {
    const t = new Date('2027-07-15T16:00:00Z');
    expect(formatTime(t, NY)).toBe('12:00 PM');
    expect(formatWeekday(t, NY)).toBe('Thursday');
    expect(formatTime(t, MUMBAI)).toBe('9:30 PM');
    expect(formatWeekday(t, MUMBAI)).toBe('Thursday');
  });

  it('crosses midnight correctly, as on the tonight screen', () => {
    const t = new Date('2027-07-15T20:02:00Z');
    expect(`${formatWeekday(t, NY)} ${formatTime(t, NY)}`).toBe('Thursday 4:02 PM');
    expect(`${formatWeekday(t, MUMBAI)} ${formatTime(t, MUMBAI)}`).toBe('Friday 1:32 AM');
  });

  it('handles zones that are not whole hours', () => {
    const t = new Date('2027-01-10T00:00:00Z');
    expect(offsetMinutes(t, MUMBAI)).toBe(330);
    expect(offsetMinutes(t, 'Asia/Kathmandu')).toBe(345);
    expect(offsetMinutes(t, 'Australia/Adelaide')).toBe(630); // summer time there in January
    expect(offsetMinutes(new Date('2027-07-10T00:00:00Z'), 'Australia/Adelaide')).toBe(570);
  });

  it('follows daylight saving in New York', () => {
    expect(offsetMinutes(new Date('2027-01-15T12:00:00Z'), NY)).toBe(-300);
    expect(offsetMinutes(new Date('2027-07-15T12:00:00Z'), NY)).toBe(-240);
    // The clocks change at 2 AM on Sunday 14 March 2027 and Sunday 7 November 2027.
    expect(offsetMinutes(new Date('2027-03-14T06:59:00Z'), NY)).toBe(-300);
    expect(offsetMinutes(new Date('2027-03-14T07:00:00Z'), NY)).toBe(-240);
    expect(offsetMinutes(new Date('2027-11-07T05:59:00Z'), NY)).toBe(-240);
    expect(offsetMinutes(new Date('2027-11-07T06:00:00Z'), NY)).toBe(-300);
  });

  it('Friday 5 PM in New York is Saturday 2:30 AM in Mumbai in summer and 3:30 AM in winter', () => {
    const summer = zonedToUtc({ year: 2027, month: 7, day: 16, hour: 17, minute: 0 }, NY);
    expect(summer.kind).toBe('exact');
    expect(formatDayTime(summer.date, MUMBAI)).toBe('Saturday 2:30 AM');
    const winter = zonedToUtc({ year: 2027, month: 1, day: 15, hour: 17, minute: 0 }, NY);
    expect(formatDayTime(winter.date, MUMBAI)).toBe('Saturday 3:30 AM');
    expect(bothZones(summer.date, { tz: NY, city: 'New York' }, { tz: MUMBAI, city: 'Mumbai' })).toBe('Friday 5 PM New York = Saturday 2:30 AM Mumbai');
  });

  it('the gap between the two cities changes on the day the clocks change', () => {
    const before = zonedToUtc({ year: 2027, month: 3, day: 13, hour: 9, minute: 0 }, NY).date;
    const after = zonedToUtc({ year: 2027, month: 3, day: 15, hour: 9, minute: 0 }, NY).date;
    expect(formatTime(before, MUMBAI)).toBe('7:30 PM');
    expect(formatTime(after, MUMBAI)).toBe('6:30 PM');
  });

  it('flags a time that does not exist when the clocks go forward', () => {
    const r = zonedToUtc({ year: 2027, month: 3, day: 14, hour: 2, minute: 30 }, NY);
    expect(r.kind).toBe('gap');
    expect(formatTime(r.date, NY)).toBe('3:30 AM');
  });

  it('flags a time that happens twice when the clocks go back, and picks the first', () => {
    const r = zonedToUtc({ year: 2027, month: 11, day: 7, hour: 1, minute: 30 }, NY);
    expect(r.kind).toBe('ambiguous');
    expect(r.date.toISOString()).toBe('2027-11-07T05:30:00.000Z');
  });

  it('round-trips wall-clock time in India, which has no daylight saving', () => {
    const r = zonedToUtc({ year: 2027, month: 7, day: 16, hour: 7, minute: 0 }, MUMBAI);
    expect(r.kind).toBe('exact');
    expect(r.date.toISOString()).toBe('2027-07-16T01:30:00.000Z');
    expect(zonedParts(r.date, MUMBAI)).toMatchObject({ year: 2027, month: 7, day: 16, hour: 7, minute: 0, weekday: 5 });
  });

  it('follows the clock change in London, which happens on a different date from New York', () => {
    expect(offsetMinutes(new Date('2027-03-20T12:00:00Z'), 'Europe/London')).toBe(0);
    expect(offsetMinutes(new Date('2027-03-28T12:00:00Z'), 'Europe/London')).toBe(60);
    expect(offsetMinutes(new Date('2027-03-20T12:00:00Z'), NY)).toBe(-240);
  });

  it('knows a real zone from a made-up one', () => {
    expect(isValidTimeZone('Asia/Kolkata')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus')).toBe(false);
    expect(isValidTimeZone('')).toBe(false);
  });

  it('formats days the way the screens show them', () => {
    expect(formatLongDay(new Date('2027-07-19T16:00:00Z'), NY)).toBe('Monday, July 19');
    expect(formatTime(new Date('2027-07-16T04:00:00Z'), NY)).toBe('12:00 AM');
  });
});

describe('working hours', () => {
  const office: OfficeHours = { tz: NY, days: [1, 2, 3, 4, 5], open: '09:00', close: '17:00', holidays: ['2027-07-05'] };

  it('is open on a Thursday at noon and closed at the weekend', () => {
    expect(isOpen(new Date('2027-07-15T16:00:00Z'), office)).toBe(true);
    expect(isOpen(new Date('2027-07-17T16:00:00Z'), office)).toBe(false);
    expect(isOpen(new Date('2027-07-15T21:00:00Z'), office)).toBe(false); // exactly 5 PM
    expect(isOpen(new Date('2027-07-15T12:59:00Z'), office)).toBe(false); // 8:59 AM
  });

  it('counts the time left today, as on the evening check-in', () => {
    expect(minutesUntilClose(new Date('2027-07-16T15:30:00Z'), office)).toBe(330); // 11:30 AM, five and a half hours left
    expect(minutesUntilClose(new Date('2027-07-17T15:30:00Z'), office)).toBe(0);
  });

  it('finds the next opening across a weekend', () => {
    const fridayEvening = new Date('2027-07-16T22:00:00Z');
    expect(nextOpen(fridayEvening, office).toISOString()).toBe('2027-07-19T13:00:00.000Z'); // Monday 9 AM
    const openNow = new Date('2027-07-15T16:00:00Z');
    expect(nextOpen(openNow, office).toISOString()).toBe(openNow.toISOString());
  });

  it('skips holidays', () => {
    const fridayEvening = new Date('2027-07-02T22:00:00Z');
    expect(nextOpen(fridayEvening, office).toISOString()).toBe('2027-07-06T13:00:00.000Z'); // Monday 5 July is closed
  });

  it('opens an hour earlier in UTC after the clocks go forward', () => {
    expect(nextOpen(new Date('2027-03-12T23:00:00Z'), office).toISOString()).toBe('2027-03-15T13:00:00.000Z');
    expect(nextOpen(new Date('2027-03-05T23:00:00Z'), office).toISOString()).toBe('2027-03-08T14:00:00.000Z');
  });

  it('counts working minutes between two moments', () => {
    // Thursday noon to Friday noon in New York: 5 hours Thursday + 3 hours Friday.
    expect(openMinutesBetween(new Date('2027-07-15T16:00:00Z'), new Date('2027-07-16T16:00:00Z'), office)).toBe(480);
    expect(openMinutesBetween(new Date('2027-07-17T16:00:00Z'), new Date('2027-07-18T16:00:00Z'), office)).toBe(0);
  });

  it('describes a countdown in plain words', () => {
    const from = new Date('2027-07-15T16:00:00Z');
    expect(countdown(from, new Date('2027-07-15T16:20:00Z'))).toBe('in 20 minutes');
    expect(countdown(from, new Date('2027-07-15T19:00:00Z'))).toBe('in 3 hours');
    expect(countdown(from, new Date('2027-07-19T16:00:00Z'))).toBe('in 4 days');
    expect(countdown(from, new Date('2027-07-15T14:00:00Z'))).toBe('2 hours ago');
  });
});
