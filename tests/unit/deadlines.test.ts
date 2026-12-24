// B1: deadlines.
//
// The 40-email part runs the SCRIPTED STAND-IN reader (date rules, not an AI). It
// does not require a perfect score: it reports the real found / missed / wrong
// numbers to report/deadline-results.json, and fails only when a hard rule is
// broken: a sentence that is not copied exactly from the email, an invented zone,
// year or time, or anything saved without the student confirming it.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { checkAgainstEmail, ScriptedDeadlineReader, sentencesOf, sentDateOf, type Found } from '@/adapters/deadlines';
import { inBothZones, relativeDays, resolveDeadline, workBackwards, yearsThatFit, type Answers } from '@/core/deadlines';
import { formatDayTime, formatTime } from '@/core/time';
import { changeDeadlineDate, confirmDeadline, deadlineCards, DeadlineError, deleteDeadline, findDeadlines, listDeadlines, listReminders, moveReminderToMatch } from '@/server/deadlines';
import { getStudent } from '@/server/engine/store';
import { ASHA_ID } from '@/server/sim/asha';
import { DEADLINE_EMAILS, type DeadlineEmail, type ExpectedDeadline } from '../../testset/deadlines/emails';
import { makeWorld, type World } from '../helpers/world';

const NY = 'America/New_York';
const MUMBAI = 'Asia/Kolkata';
const ASHA = { home_tz: MUMBAI, home_city: 'Mumbai', their_tz: NY, their_city: 'New York' };

// ---------- scoring the 40 emails ----------

type Outcome = { id: string; about: string; expected: number; found: number; missed: number; wrong: number; extra: number; notes: string[] };

function differences(e: ExpectedDeadline, f: Found): string[] {
  const out: string[] = [];
  const d = f.date;
  if (e.date.kind === 'calendar') {
    if (d.kind !== 'calendar' || d.day !== e.date.day || d.month !== e.date.month || d.year !== e.date.year) out.push(`date read as ${JSON.stringify(d)}`);
  } else if (e.date.kind === 'numeric') {
    if (d.kind !== 'numeric' || d.first !== e.date.first || d.second !== e.date.second || d.year !== e.date.year) out.push(`a date that can be read two ways was read as ${JSON.stringify(d)}`);
  } else if (e.date.kind === 'relative') {
    if (d.kind !== 'relative') out.push(`a relative day was read as ${JSON.stringify(d)}`);
    else if (e.date.days && (!f.sentOn || JSON.stringify(relativeDays(d.rule, f.sentOn)) !== JSON.stringify(e.date.days))) out.push(`"${f.dateWords}" did not come out as the expected day(s)`);
  } else out.push('a day with no month cannot be expressed by this reader');
  const t = f.time;
  if (e.time === null ? t !== null : e.time === 'midnight' ? t?.kind !== 'midnight' : e.time === 'words' ? t?.kind !== 'words' : !(t?.kind === 'clock' && t.hour === e.time.hour && t.minute === e.time.minute)) {
    out.push(`time read as ${JSON.stringify(t)}`);
  }
  const z = f.zone;
  if (e.zone === null ? z !== null : e.zone === 'ambiguous' ? !(z && z.iana === null && z.candidates.length > 1) : z?.iana !== e.zone) out.push(`zone read as ${JSON.stringify(z)}`);
  if (!!e.quoted !== f.quoted) out.push(e.quoted ? 'not marked as coming from a quoted message' : 'wrongly marked as quoted');
  const needs = [...resolveDeadline(f).needs].sort();
  if (out.length === 0 && JSON.stringify(needs) !== JSON.stringify([...e.needs].sort())) out.push(`would ask about ${needs.join(', ') || 'nothing'} instead of ${e.needs.join(', ') || 'nothing'}`);
  return out;
}

function score(email: DeadlineEmail, found: Found[]): Outcome {
  const o: Outcome = { id: email.id, about: email.about, expected: email.expect.length, found: 0, missed: 0, wrong: 0, extra: 0, notes: [] };
  const left = [...found];
  for (const e of email.expect) {
    const i = left.findIndex((f) => f.sentence.includes(e.inSentence));
    if (i === -1) {
      o.missed += 1;
      o.notes.push(`Missed: "${e.inSentence}"`);
      continue;
    }
    const [f] = left.splice(i, 1);
    const diff = differences(e, f);
    if (diff.length === 0) o.found += 1;
    else {
      o.wrong += 1;
      o.notes.push(`Wrong: "${e.inSentence}": ${diff.join('; ')}`);
    }
  }
  for (const f of left) {
    o.extra += 1;
    o.notes.push(`Reported something that is not a deadline: "${f.sentence.slice(0, 90)}"`);
  }
  return o;
}

const reader = new ScriptedDeadlineReader();
const outcomes: Outcome[] = [];
const allFound = new Map<string, Found[]>();

describe('the 40 sample emails, read by the scripted stand-in', () => {
  it('has 40 emails, each with its own id, including the kinds the brief asks for', () => {
    expect(DEADLINE_EMAILS).toHaveLength(40);
    expect(new Set(DEADLINE_EMAILS.map((e) => e.id)).size).toBe(40);
    const all = DEADLINE_EMAILS.flatMap((e) => e.expect);
    expect(DEADLINE_EMAILS.filter((e) => e.expect.length === 0).length).toBeGreaterThanOrEqual(3); // no deadline at all
    expect(DEADLINE_EMAILS.filter((e) => e.expect.length === 2).length).toBeGreaterThanOrEqual(2); // two dates
    expect(all.filter((e) => e.zone === null).length).toBeGreaterThanOrEqual(10); // no time zone
    expect(all.filter((e) => e.date.kind === 'numeric').length).toBeGreaterThanOrEqual(1); // day first or month first
    expect(all.filter((e) => e.date.kind === 'relative').length).toBeGreaterThanOrEqual(4); // "by this Friday"
    expect(all.filter((e) => e.quoted).length).toBeGreaterThanOrEqual(1); // a quoted older message
  });

  for (const email of DEADLINE_EMAILS) {
    it(`${email.id}: ${email.about}: every hard rule holds`, async () => {
      const found = await reader.read(email.text);
      allFound.set(email.id, found);
      outcomes.push(score(email, found));
      for (const f of found) {
        // The sentence is copied from the email character for character.
        expect(email.text.includes(f.sentence), `sentence not in the email: "${f.sentence}"`).toBe(true);
        expect(f.sentence.includes(f.dateWords), `date words not in the sentence: "${f.dateWords}"`).toBe(true);
        // A zone is never invented: the words that state it are in the email.
        if (f.zone) expect(email.text.toLowerCase().includes(f.zone.said.toLowerCase()), `zone "${f.zone.said}" is not in the email`).toBe(true);
        // A year is never invented: the email writes it.
        if (f.date.kind !== 'relative' && f.date.year !== null) {
          const y = String(f.date.year);
          expect(f.dateWords.includes(y) || /[/.-]\d{2}$/.test(f.dateWords), `year ${y} is not written with the date`).toBe(true);
        }
        // A time is never invented: its words are in the sentence.
        if (f.time) expect(f.sentence.toLowerCase().includes(f.time.words.toLowerCase()), `time "${f.time.words}" is not in the sentence`).toBe(true);
        // The reader's own output survives the same check that is applied to a model's or a browser's.
        expect(checkAgainstEmail(f, email.text)).toEqual(f);
        // Whatever is missing stays a question. Code never fills it in.
        const r = resolveDeadline(f);
        if (!f.zone?.iana) expect(r.needs).toContain('zone');
        if (f.date.kind === 'calendar' && f.date.year === null) expect(r.needs).toContain('year');
        if (f.date.kind === 'numeric') expect(r.needs).toContain('order');
        if (!f.time || f.time.kind === 'words') expect(r.needs).toContain('time');
        if (f.time?.kind === 'midnight') expect(r.needs).toContain('midnight');
        if (r.needs.length > 0) expect(r.dueAt).toBeNull();
      }
    });
  }

  it('writes the real numbers to report/deadline-results.json, and they add up', () => {
    expect(outcomes).toHaveLength(40);
    const sum = (k: 'expected' | 'found' | 'missed' | 'wrong' | 'extra') => outcomes.reduce((n, o) => n + o[k], 0);
    const result = {
      generatedAt: new Date().toISOString(),
      model: reader.name,
      isStandIn: true,
      notice: 'Read by a scripted stand-in that follows date rules. It is not an AI. The real model has not been tested on these emails.',
      total: outcomes.length,
      deadlinesInTheEmails: sum('expected'),
      found: sum('found'),
      missed: sum('missed'),
      wrong: sum('wrong') + sum('extra'),
      wrongDetails: { readWrongly: sum('wrong'), notADeadline: sum('extra') },
      emailsReadCorrectly: outcomes.filter((o) => o.missed === 0 && o.wrong === 0 && o.extra === 0).length,
      perEmail: outcomes.slice().sort((a, b) => a.id.localeCompare(b.id)),
    };
    // Every expected deadline is counted exactly once.
    expect(result.found + result.missed + result.wrongDetails.readWrongly).toBe(result.deadlinesInTheEmails);
    for (const o of outcomes) expect(o.found + o.missed + o.wrong).toBe(o.expected);
    expect(result.wrong).toBe(result.wrongDetails.readWrongly + result.wrongDetails.notADeadline);
    const dir = path.join(process.cwd(), 'report');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'deadline-results.json'), `${JSON.stringify(result, null, 2)}\n`);
    const back = JSON.parse(fs.readFileSync(path.join(dir, 'deadline-results.json'), 'utf8')) as typeof result;
    expect(back.isStandIn).toBe(true);
    expect(back.perEmail).toHaveLength(40);
  });
});

// ---------- small pieces of the reader ----------

describe('reading: sentences and sent dates', () => {
  it('cuts an email into sentences that are exact pieces of it', () => {
    const email = 'Hi Asha,\n\nPlease send it by 5 p.m. on Friday. Thanks for your help.\n\n> Older text here.\n';
    const pieces = sentencesOf(email);
    for (const p of pieces) expect(email.includes(p.text)).toBe(true);
    expect(pieces.map((p) => p.text)).toContain('Please send it by 5 p.m. on Friday.');
    expect(pieces.find((p) => p.text.includes('Older text'))?.quoted).toBe(true);
  });

  it('takes the sent date from the header only when it is a full date', () => {
    expect(sentDateOf('Date: Thu, 15 Jul 2027 09:12:44 -0400\n\nHello')).toEqual({ year: 2027, month: 7, day: 15 });
    expect(sentDateOf('Sent: Tuesday, July 13, 2027 3:41 PM\n\nHello')).toEqual({ year: 2027, month: 7, day: 13 });
    expect(sentDateOf('Date: 03/04/2027\n\nHello')).toBeNull(); // could be March or April: not guessed
    expect(sentDateOf('Hello, no header here.')).toBeNull();
  });

  it('drops anything a reader claims that the email does not say', () => {
    const email = 'Please submit your form by July 16 at 5 PM.';
    const claimed: Found = {
      title: 'Form',
      sentence: 'Please submit your form by July 16 at 5 PM.',
      dateWords: 'July 16',
      date: { kind: 'calendar', day: 16, month: 7, year: 2027, weekday: null },
      time: { kind: 'clock', hour: 17, minute: 0, words: '5 PM' },
      zone: { said: 'ET', iana: NY, candidates: [], season: null },
      quoted: false,
      sentOn: { year: 2027, month: 7, day: 1 },
    };
    const checked = checkAgainstEmail(claimed, email);
    expect(checked?.zone).toBeNull(); // the email states no zone
    expect(checked?.date).toMatchObject({ year: null }); // the email states no year
    expect(checked?.sentOn).toBeNull(); // the email has no sent date
    expect(checked?.time).toEqual(claimed.time); // the time is there
    expect(checkAgainstEmail({ ...claimed, sentence: 'Please submit your form by July 17 at 5 PM.' }, email)).toBeNull();
  });
});

// ---------- code does all time conversion ----------

function found(date: Found['date'], time: Found['time'], zone: string | null, extra: Partial<Found> = {}): Found {
  return { title: 'Test', sentence: 'x', dateWords: 'x', date, time, zone: zone ? { said: zone, iana: zone, candidates: [], season: null } : null, quoted: false, sentOn: null, ...extra };
}
const at = (hour: number, minute = 0): Found['time'] => ({ kind: 'clock', hour, minute, words: `${hour}:${String(minute).padStart(2, '0')}` });
const cal = (day: number, month: number, year: number | null, weekday: number | null = null): Found['date'] => ({ kind: 'calendar', day, month, year, weekday });
const due = (f: Found, a: Answers = {}) => resolveDeadline(f, a);

describe('time zones: India and daylight saving', () => {
  it('Friday 5 PM New York is Saturday 2:30 AM in Mumbai in summer and 3:30 AM in winter', () => {
    const summer = due(found(cal(16, 7, 2027), at(17), NY));
    expect(summer.needs).toEqual([]);
    expect(summer.dueAt?.toISOString()).toBe('2027-07-16T21:00:00.000Z');
    expect(inBothZones(summer.dueAt!, NY, ASHA)).toBe('Friday 5 PM New York = Saturday 2:30 AM Mumbai');
    const winter = due(found(cal(15, 1, 2027), at(17), NY));
    expect(winter.dueAt?.toISOString()).toBe('2027-01-15T22:00:00.000Z');
    expect(inBothZones(winter.dueAt!, NY, ASHA)).toBe('Friday 5 PM New York = Saturday 3:30 AM Mumbai');
  });

  it('a deadline in the student\'s own zone is said once', () => {
    const r = due(found(cal(16, 7, 2027), at(17), MUMBAI));
    expect(inBothZones(r.dueAt!, MUMBAI, ASHA)).toBe('Friday 5 PM Mumbai');
  });

  it('14 March 2027, the night the US clocks go forward: 2:30 AM does not exist, and is asked about', () => {
    const r = due(found(cal(14, 3, 2027), at(2, 30), NY));
    expect(r.needs).toEqual(['no_such_time']);
    expect(r.dueAt).toBeNull();
    expect(due(found(cal(14, 3, 2027), at(1, 59), NY)).dueAt?.toISOString()).toBe('2027-03-14T06:59:00.000Z');
    expect(due(found(cal(14, 3, 2027), at(3, 0), NY)).dueAt?.toISOString()).toBe('2027-03-14T07:00:00.000Z');
    // The same wall-clock deadline the day before and the day after is an hour apart in Mumbai.
    expect(formatTime(due(found(cal(13, 3, 2027), at(17), NY)).dueAt!, MUMBAI)).toBe('3:30 AM');
    expect(formatTime(due(found(cal(15, 3, 2027), at(17), NY)).dueAt!, MUMBAI)).toBe('2:30 AM');
  });

  it('7 November 2027, the night the US clocks go back: 1:30 AM happens twice, and is asked about', () => {
    const f = found(cal(7, 11, 2027), at(1, 30), NY);
    expect(due(f).needs).toEqual(['happens_twice']);
    expect(due(f).dueAt).toBeNull();
    expect(due(f, { twice: 'first' }).dueAt?.toISOString()).toBe('2027-11-07T05:30:00.000Z');
    expect(due(f, { twice: 'second' }).dueAt?.toISOString()).toBe('2027-11-07T06:30:00.000Z');
    expect(due(found(cal(7, 11, 2027), at(2, 30), NY)).dueAt?.toISOString()).toBe('2027-11-07T07:30:00.000Z');
  });

  it('Kathmandu is 5 hours 45 minutes ahead, fifteen minutes ahead of Mumbai', () => {
    const r = due(found(cal(9, 8, 2027), at(16, 15), 'Asia/Kathmandu'));
    expect(r.dueAt?.toISOString()).toBe('2027-08-09T10:30:00.000Z');
    expect(inBothZones(r.dueAt!, 'Asia/Kathmandu', ASHA)).toBe('Monday 4:15 PM Kathmandu = Monday 4 PM Mumbai');
  });

  it('Adelaide is 10 hours 30 minutes ahead in January and 9 hours 30 minutes ahead in July', () => {
    expect(due(found(cal(15, 1, 2027), at(9), 'Australia/Adelaide')).dueAt?.toISOString()).toBe('2027-01-14T22:30:00.000Z');
    expect(due(found(cal(15, 7, 2027), at(9), 'Australia/Adelaide')).dueAt?.toISOString()).toBe('2027-07-14T23:30:00.000Z');
  });

  it('London and New York are four hours apart, not five, in the weeks when only one has changed its clocks', () => {
    // 20 March 2027: the US changed on 14 March, the UK changes on 28 March.
    const spring = due(found(cal(20, 3, 2027), at(17), 'Europe/London'));
    expect(formatDayTime(spring.dueAt!, NY)).toBe('Saturday 1 PM');
    // 3 November 2027: the UK changed back on 31 October, the US changes back on 7 November.
    const autumn = due(found(cal(3, 11, 2027), at(17), 'Europe/London'));
    expect(formatDayTime(autumn.dueAt!, NY)).toBe('Wednesday 1 PM');
    // An ordinary week: five hours.
    expect(formatDayTime(due(found(cal(16, 7, 2027), at(17), 'Europe/London')).dueAt!, NY)).toBe('Friday 12 PM');
    // 28 March 2027 in London: 1:30 AM does not exist there.
    expect(due(found(cal(28, 3, 2027), at(1, 30), 'Europe/London')).needs).toEqual(['no_such_time']);
  });

  it('midnight is asked about: the start of that day or the end of it', () => {
    const f = found(cal(31, 7, 2027), { kind: 'midnight', words: 'midnight' }, 'America/Los_Angeles');
    expect(due(f).needs).toEqual(['midnight']);
    expect(due(f, { midnight: 'start' }).dueAt?.toISOString()).toBe('2027-07-31T07:00:00.000Z');
    expect(due(f, { midnight: 'end' }).dueAt?.toISOString()).toBe('2027-08-01T07:00:00.000Z');
    // 11:59 PM is plain.
    expect(due(found(cal(31, 7, 2027), at(23, 59), 'America/Los_Angeles')).dueAt?.toISOString()).toBe('2027-08-01T06:59:00.000Z');
  });

  it('crosses the end of the year correctly', () => {
    const r = due(found(cal(31, 12, 2027), at(23, 30), NY));
    expect(r.dueAt?.toISOString()).toBe('2028-01-01T04:30:00.000Z');
    expect(inBothZones(r.dueAt!, NY, ASHA)).toBe('Friday 11:30 PM New York = Saturday 10 AM Mumbai');
    const thursday = { year: 2027, month: 12, day: 30 };
    expect(relativeDays({ type: 'weekday', weekday: 1, which: 'bare' }, thursday)).toEqual([{ year: 2028, month: 1, day: 3 }]);
    expect(relativeDays({ type: 'tomorrow' }, { year: 2027, month: 12, day: 31 })).toEqual([{ year: 2028, month: 1, day: 1 }]);
    expect(relativeDays({ type: 'days', count: 3, business: true }, thursday)).toEqual([{ year: 2028, month: 1, day: 4 }]);
    expect(relativeDays({ type: 'end_of_month' }, thursday)).toEqual([{ year: 2027, month: 12, day: 31 }]);
    // 29 February exists in 2028 and not in 2027.
    expect(due(found(cal(29, 2, 2028), at(9), NY)).needs).toEqual([]);
    expect(due(found(cal(29, 2, 2027), at(9), NY)).needs).toEqual(['no_such_day']);
  });

  it('"EST" on a summer date is asked about, and both answers are an hour apart', () => {
    const f = found(cal(16, 7, 2027), at(17), null, { zone: { said: 'EST', iana: NY, candidates: [], season: 'standard' } });
    expect(due(f).needs).toEqual(['zone_season']);
    expect(due(f, { season: 'as_written' }).dueAt?.toISOString()).toBe('2027-07-16T22:00:00.000Z');
    expect(due(f, { season: 'local_clock' }).dueAt?.toISOString()).toBe('2027-07-16T21:00:00.000Z');
    // In January "EST" is simply right.
    const winter = found(cal(15, 1, 2027), at(17), null, { zone: { said: 'EST', iana: NY, candidates: [], season: 'standard' } });
    expect(due(winter).needs).toEqual([]);
  });
});

describe('nothing is guessed', () => {
  it('never fills in a missing time zone', () => {
    const f = found(cal(16, 7, 2027), at(17), null);
    expect(due(f).needs).toEqual(['zone']);
    expect(due(f).dueAt).toBeNull();
    expect(due(f, { zone: 'Not/AZone' }).needs).toEqual(['zone']);
    expect(due(f, { zone: MUMBAI }).dueAt?.toISOString()).toBe('2027-07-16T11:30:00.000Z');
  });

  it('never fills in a missing year, and only hints at the years that fit the weekday', () => {
    const f = found(cal(16, 7, null, 5), at(17), NY);
    expect(due(f).needs).toEqual(['year']);
    expect(yearsThatFit(f, 2027)).toEqual([2027]);
    expect(due(f, { year: 2027 }).needs).toEqual([]);
    // The weekday and the date disagree in 2026: the student has to look.
    expect(due(f, { year: 2026 }).needs).toEqual(['weekday_mismatch']);
    expect(due(f, { year: 2026 }).mismatch).toBe('16 July 2026 is a Thursday. The email says Friday.');
    expect(due(f, { year: 2026, dateIsRight: true }).dueAt?.toISOString()).toBe('2026-07-16T21:00:00.000Z');
  });

  it('never picks between day-first and month-first', () => {
    const f = found({ kind: 'numeric', first: 3, second: 4, year: 2028, weekday: null }, at(9), NY);
    expect(due(f).needs).toEqual(['order']);
    expect(due(f, { order: 'day_first' }).dueAt?.toISOString()).toBe('2028-04-03T13:00:00.000Z');
    expect(due(f, { order: 'month_first' }).dueAt?.toISOString()).toBe('2028-03-04T14:00:00.000Z');
  });

  it('never fills in a missing time', () => {
    const f = found(cal(16, 7, 2027), null, NY);
    expect(due(f).needs).toEqual(['time']);
    expect(due(found(cal(16, 7, 2027), { kind: 'words', words: 'end of day' }, NY)).needs).toEqual(['time']);
    expect(due(f, { hour: 17, minute: 0 }).dueAt?.toISOString()).toBe('2027-07-16T21:00:00.000Z');
    expect(due(f, { hour: 25 }).needs).toEqual(['time']);
  });

  it('asks when the email was sent before working out "by Friday", and asks which day when there are two', () => {
    const friday: Found['date'] = { kind: 'relative', rule: { type: 'weekday', weekday: 5, which: 'bare' } };
    expect(due(found(friday, at(17), NY)).needs).toEqual(['sent_date']);
    const tuesday = { year: 2027, month: 7, day: 13 };
    expect(due(found(friday, at(17), NY), { sentOn: tuesday }).dueAt?.toISOString()).toBe('2027-07-16T21:00:00.000Z');
    const next: Found['date'] = { kind: 'relative', rule: { type: 'weekday', weekday: 5, which: 'next' } };
    const r = due(found(next, at(17), NY, { sentOn: tuesday }));
    expect(r.needs).toEqual(['which_day']);
    expect(r.days).toEqual([{ year: 2027, month: 7, day: 16 }, { year: 2027, month: 7, day: 23 }]);
    expect(due(found(next, at(17), NY, { sentOn: tuesday }), { pick: 1 }).dueAt?.toISOString()).toBe('2027-07-23T21:00:00.000Z');
    // Sent on a Friday: "by Friday" could be today or a week from today.
    expect(due(found(friday, at(17), NY, { sentOn: { year: 2027, month: 7, day: 16 } })).needs).toEqual(['which_day']);
    // "End of the week" is Friday to some and Sunday to others.
    expect(relativeDays({ type: 'end_of_week' }, tuesday)).toEqual([{ year: 2027, month: 7, day: 16 }, { year: 2027, month: 7, day: 18 }]);
    expect(relativeDays({ type: 'days', count: 10, business: true }, { year: 2027, month: 7, day: 1 })).toEqual([{ year: 2027, month: 7, day: 15 }]);
  });

  it('works backwards: who has to answer first, and is a weekend in the way', () => {
    const office = { tz: NY, days: [1, 2, 3, 4, 5], open: '09:00', close: '17:00' };
    const thursdayNoon = new Date('2027-07-15T16:00:00Z');
    expect(workBackwards(thursdayNoon, new Date('2027-07-16T21:00:00Z'), office, 'registrar')).toEqual({ askTonight: true, line: 'This needs an answer from the registrar first. Ask tonight.' });
    const fridayNoon = new Date('2027-07-16T16:00:00Z');
    expect(workBackwards(fridayNoon, new Date('2027-07-19T15:00:00Z'), office, 'office')).toEqual({ askTonight: true, line: "This needs an answer from the office first, and they're closed at the weekend. Ask tonight." });
    const far = workBackwards(thursdayNoon, new Date('2027-08-20T21:00:00Z'), office, 'student health office');
    expect(far.askTonight).toBe(false);
    expect(far.line).toBe('This needs an answer from the student health office first. They have about 26 working days to reply, not counting weekends.');
    expect(workBackwards(thursdayNoon, new Date('2027-07-14T21:00:00Z'), office, 'registrar').line).toBe('This date has already passed.');
  });
});

// ---------- saving: only after the student confirms ----------

const TRANSCRIPT = `From: Office of the Registrar <registrar@northfield.example>
Date: Mon, 12 Jul 2027 10:02:11 -0400

Please submit your final transcript by Friday, July 16 at 5 PM.`;

let world: World | null = null;
afterEach(async () => {
  await world?.db.close();
  world = null;
});

async function setUp(mode: 'wait' | 'suggest' | 'small' = 'suggest') {
  world = await makeWorld();
  await world.db.query('UPDATE students SET proactive_mode = $2 WHERE id = $1', [ASHA_ID, mode]);
  const student = await getStudent(world.db, ASHA_ID);
  return { w: world, db: world.db, student, now: world.clock.now() };
}

describe('saving a deadline', () => {
  it('reading an email saves nothing, for any of the 40', async () => {
    const { db } = await setUp();
    for (const email of DEADLINE_EMAILS) await findDeadlines(reader, email.text);
    expect(await listDeadlines(db, ASHA_ID)).toEqual([]);
    expect(await listReminders(db, ASHA_ID)).toEqual([]);
    await expect(findDeadlines(reader, '   ')).rejects.toThrow('Paste the email first.');
  });

  it('refuses to save while anything is unanswered, and saves once the student has answered', async () => {
    const { db, student, now } = await setUp();
    const [f] = await findDeadlines(reader, TRANSCRIPT);
    expect(f.sentence).toBe('Please submit your final transcript by Friday, July 16 at 5 PM.');
    expect(resolveDeadline(f).needs).toEqual(['year', 'zone']);
    const save = (answers: Answers, extra: Partial<Parameters<typeof confirmDeadline>[2]> = {}) => confirmDeadline(db, student, { email: TRANSCRIPT, found: f, answers, title: 'Transcript', playbookId: 'university-office', now, ...extra });

    await expect(save({})).rejects.toThrow('The email does not say the year. Which year?');
    await expect(save({ year: 2027 })).rejects.toThrow('The email does not say which time zone. Which one?');
    expect(await listDeadlines(db, ASHA_ID)).toEqual([]);

    const id = await save({ year: 2027, zone: NY });
    const rows = await listDeadlines(db, ASHA_ID);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id, title: 'Transcript', source_tz: NY, source_sentence: 'Please submit your final transcript by Friday, July 16 at 5 PM.', needs_answer_from: 'registrar', playbook_id: 'university-office' });
    expect(new Date(rows[0].due_at).toISOString()).toBe('2027-07-16T21:00:00.000Z');
    // A reminder the day before, at 9 AM in her own time.
    const reminders = await listReminders(db, ASHA_ID);
    expect(reminders).toHaveLength(1);
    expect(new Date(reminders[0].remind_at).toISOString()).toBe('2027-07-15T03:30:00.000Z');
    await expect(save({ year: 2027, zone: NY })).rejects.toThrow('You already saved this one.');
  });

  it('checks the sentence against the email again, and ignores a zone or year the email does not state', async () => {
    const { db, student, now } = await setUp();
    const [f] = await findDeadlines(reader, TRANSCRIPT);
    // A browser sends back a changed sentence.
    await expect(confirmDeadline(db, student, { email: TRANSCRIPT, found: { ...f, sentence: 'Please submit your final transcript by Friday, July 30 at 5 PM.' }, answers: { year: 2027, zone: NY }, title: 'T', playbookId: null, now })).rejects.toThrow(
      'That sentence is not in the email you pasted',
    );
    // A browser sends back a zone and a year the email never states: both are dropped, so the questions come back.
    const forged = { ...f, zone: { said: 'ET', iana: NY, candidates: [], season: null }, date: { ...f.date, year: 2027 } };
    await expect(confirmDeadline(db, student, { email: TRANSCRIPT, found: forged, answers: {}, title: 'T', playbookId: null, now })).rejects.toThrow('The email does not say the year. Which year?');
    await expect(confirmDeadline(db, student, { email: TRANSCRIPT, found: { nonsense: true }, answers: {}, title: 'T', playbookId: null, now })).rejects.toThrow(DeadlineError);
    await expect(confirmDeadline(db, student, { email: TRANSCRIPT, found: f, answers: { year: 2027, zone: NY }, title: 'T', playbookId: 'not-a-playbook', now })).rejects.toThrow('Pick who needs to answer from the list.');
    // A date that has already passed is not saved.
    await expect(confirmDeadline(db, student, { email: TRANSCRIPT, found: f, answers: { year: 2026, zone: NY, dateIsRight: true }, title: 'T', playbookId: null, now })).rejects.toThrow('That date has already passed');
    expect(await listDeadlines(db, ASHA_ID)).toEqual([]);
  });

  it('lists a saved deadline in both zones with a countdown and one tap to hand it off', async () => {
    const { db, student, now } = await setUp();
    const [f] = await findDeadlines(reader, TRANSCRIPT);
    const id = await confirmDeadline(db, student, { email: TRANSCRIPT, found: f, answers: { year: 2027, zone: NY }, title: 'Transcript', playbookId: 'university-office', now });
    const [card] = await deadlineCards(db, student, now);
    expect(card.both).toBe('Friday 5 PM New York = Saturday 2:30 AM Mumbai');
    expect(card.countdown).toBe('in 29 hours');
    expect(card.reminder?.when).toBe('Thursday 9 AM, July 15');
    expect(card.handoff).toEqual({
      href: `/handoff?playbook=university-office&deadline=${id}&goal=${encodeURIComponent('Ask the registrar about my transcript deadline.')}`,
      line: 'This needs an answer from the registrar first. Ask tonight.',
      askTonight: true,
    });
    expect(card.local).toEqual({ date: '2027-07-16', time: '17:00', zone: NY });
  });
});

describe('changing a date by hand: the reminder follows the setting', () => {
  async function saved(mode: 'wait' | 'suggest' | 'small') {
    const s = await setUp(mode);
    const [f] = await findDeadlines(reader, TRANSCRIPT);
    const id = await confirmDeadline(s.db, s.student, { email: TRANSCRIPT, found: f, answers: { year: 2027, zone: NY }, title: 'Transcript', playbookId: null, now: s.now });
    return { ...s, id };
  }

  it('"Small things": the reminder moves with the deadline and it is listed as handled', async () => {
    const { db, student, id, now } = await saved('small');
    expect(await changeDeadlineDate(db, student, id, { date: '2027-07-19', time: '17:00' }, now)).toEqual({ reminderMoved: true });
    expect(new Date((await listDeadlines(db, ASHA_ID))[0].due_at).toISOString()).toBe('2027-07-19T21:00:00.000Z');
    const [r] = await listReminders(db, ASHA_ID);
    expect(new Date(r.remind_at).toISOString()).toBe('2027-07-18T03:30:00.000Z'); // Sunday 9 AM in Mumbai
    expect(r.moved_note).toBe('You changed the date, so I moved the reminder with it.');
    const handled = await db.query<{ title: string; why: string; bucket: string }>("SELECT title, why, bucket FROM suggestions WHERE student_id = $1 AND kind = 'reminder_moved'", [ASHA_ID]);
    expect(handled).toEqual([{ title: 'Transcript reminder', why: 'Moved to Sunday when you changed the deadline.', bucket: 'handled' }]);
    const [card] = await deadlineCards(db, student, now);
    expect(card.offerReminderMove).toBe(false);
    expect(card.reminder?.stale).toBe(false);
  });

  it('"Suggest": the reminder stays, the screen offers to move it, and it moves only when she says so', async () => {
    const { db, student, id, now } = await saved('suggest');
    expect(await changeDeadlineDate(db, student, id, { date: '2027-07-19', time: '17:00' }, now)).toEqual({ reminderMoved: false });
    expect(new Date((await listReminders(db, ASHA_ID))[0].remind_at).toISOString()).toBe('2027-07-15T03:30:00.000Z');
    expect(await db.query("SELECT 1 FROM suggestions WHERE kind = 'reminder_moved'")).toEqual([]);
    let [card] = await deadlineCards(db, student, now);
    expect(card.offerReminderMove).toBe(true);
    await moveReminderToMatch(db, student, id);
    expect(new Date((await listReminders(db, ASHA_ID))[0].remind_at).toISOString()).toBe('2027-07-18T03:30:00.000Z');
    [card] = await deadlineCards(db, student, now);
    expect(card.offerReminderMove).toBe(false);
  });

  it('"Wait for me": the reminder stays and nothing is offered', async () => {
    const { db, student, id, now } = await saved('wait');
    expect(await changeDeadlineDate(db, student, id, { date: '2027-07-19', time: '17:00' }, now)).toEqual({ reminderMoved: false });
    expect(new Date((await listReminders(db, ASHA_ID))[0].remind_at).toISOString()).toBe('2027-07-15T03:30:00.000Z');
    const [card] = await deadlineCards(db, student, now);
    expect(card.offerReminderMove).toBe(false);
    expect(card.reminder?.stale).toBe(true);
  });

  it('refuses a time that does not exist or happens twice, a past date, and somebody else\'s deadline', async () => {
    const { db, student, id, now } = await saved('small');
    await expect(changeDeadlineDate(db, student, id, { date: '2028-03-12', time: '02:30' }, now)).rejects.toThrow('The clocks go forward that night');
    await expect(changeDeadlineDate(db, student, id, { date: '2027-11-07', time: '01:30' }, now)).rejects.toThrow('that time happens twice');
    await expect(changeDeadlineDate(db, student, id, { date: '2027-07-01', time: '09:00' }, now)).rejects.toThrow('That date has already passed.');
    await expect(changeDeadlineDate(db, student, id, { date: '2027-02-30', time: '09:00' }, now)).rejects.toThrow('That date does not exist.');
    await expect(changeDeadlineDate(db, student, id, { date: 'soon', time: '09:00' }, now)).rejects.toThrow('Pick a date and a time.');
    await expect(changeDeadlineDate(db, { ...student, id: 'someone_else' }, id, { date: '2027-07-19', time: '17:00' }, now)).rejects.toThrow('That deadline was not found.');
    expect(new Date((await listDeadlines(db, ASHA_ID))[0].due_at).toISOString()).toBe('2027-07-16T21:00:00.000Z');
  });

  it('deleting a deadline removes its reminder too', async () => {
    const { db, student, id } = await saved('suggest');
    await deleteDeadline(db, student, id);
    expect(await listDeadlines(db, ASHA_ID)).toEqual([]);
    expect(await listReminders(db, ASHA_ID)).toEqual([]);
    await expect(deleteDeadline(db, student, id)).rejects.toThrow('That deadline was not found.');
  });
});

afterAll(() => {
  // A short line in the test output, so the numbers are visible without opening the file.
  if (outcomes.length === 40) {
    const n = (k: 'expected' | 'found' | 'missed' | 'wrong' | 'extra') => outcomes.reduce((a, o) => a + o[k], 0);
    console.log(`Deadline reader (scripted stand-in): ${n('expected')} deadlines in 40 emails: ${n('found')} found, ${n('missed')} missed, ${n('wrong')} read wrongly, ${n('extra')} reported that are not deadlines.`);
  }
});
