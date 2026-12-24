// The visa alert test from section 8 of the brief: replay six past monthly updates.
// Every change must trigger one correct alert, with no duplicates, and no alert when
// nothing changed or the page fails to load. The six updates here are invented examples.
import { afterEach, describe, expect, it } from 'vitest';
import { CHECKED_LINKS, NOT_ADVICE, SAMPLE_CONSULATES, SAMPLE_VISA_TYPES, VISA_STEPS } from '@/server/visa/data';
import { addDate, checkDate, describeDate, listDates } from '@/server/visa/dates';
import { checkPages, FOLLOWED_PAGES, SamplePageWatcher, type PageWatcher } from '@/server/visa/pages';
import { playNextExample, setStep, visaView } from '@/server/visa/view';
import {
  alertMessage,
  checkForUpdate,
  chooseConsulate,
  compareUpdates,
  EXAMPLE_UPDATES,
  exampleRaw,
  getWatch,
  listAlerts,
  listNotices,
  parseUpdate,
  SampleWaitTimes,
  type LoadResult,
  type WaitTimeSource,
  type WaitTimeUpdate,
} from '@/server/visa/waittimes';
import { getStudent } from '@/server/engine/store';
import { makeWorld, type World } from '../helpers/world';

const TYPES = SAMPLE_VISA_TYPES.map((t) => t.id);
const ZONES = { home_tz: 'Asia/Kolkata', home_city: 'Mumbai', their_tz: 'America/New_York', their_city: 'New York' };

let world: World | null = null;
afterEach(async () => {
  await world?.db.close();
  world = null;
});

async function watching(consulate = 'mumbai', type = 'F-1'): Promise<World> {
  world = await makeWorld();
  expect(await chooseConsulate(world.db, world.studentId, consulate, type, world.clock.now(), TYPES)).toEqual({ ok: true });
  return world;
}

function update(i: number): WaitTimeUpdate {
  const p = parseUpdate(exampleRaw(i));
  if (!p.ok) throw new Error(p.problem);
  return p.update;
}

/** A source that returns whatever it is told to, and counts how often it is asked. */
class FakeSource implements WaitTimeSource {
  readonly name = 'Test source';
  calls = 0;
  constructor(
    public next: LoadResult,
    readonly live = false,
  ) {}
  async latest(): Promise<LoadResult> {
    this.calls += 1;
    return this.next;
  }
}

describe('visa alerts: replaying six monthly updates', () => {
  it('there are six example updates, a month apart', () => {
    expect(EXAMPLE_UPDATES).toBe(6);
    expect([0, 1, 2, 3, 4, 5].map((i) => update(i).publishedOn)).toEqual(['2027-02-01', '2027-03-01', '2027-04-01', '2027-05-01', '2027-06-01', '2027-07-01']);
    for (let i = 0; i < 6; i++) expect(update(i).example).toBe(true);
  });

  it('every change triggers exactly one correct alert, and nothing else does', async () => {
    const w = await watching('mumbai', 'F-1');
    const seen: string[][] = [];
    const statuses: string[] = [];
    for (let i = 0; i < EXAMPLE_UPDATES; i++) {
      w.clock.advanceMinutes(30 * 24 * 60);
      const r = await checkForUpdate(w.db, w.studentId, new SampleWaitTimes(i), w.clock.now());
      statuses.push(r.status);
      seen.push(r.alerts.map((a) => a.message));
    }
    expect(statuses).toEqual(['baseline', 'no_change', 'alerted', 'alerted', 'no_change', 'alerted']);
    expect(seen).toEqual([
      [],
      [],
      ['Mumbai went from 4 months to 2 (example).'],
      ['Chennai went from 3 months to 4 (example).', 'New Delhi went from 5 months to 3 (example).'],
      [],
      ['Mumbai went from 2 months to 3 (example).', 'Hyderabad went from 4 months to 3 (example).'],
    ]);
    // What was stored is the same five alerts, each with its update date and source.
    const stored = await listAlerts(w.db, w.studentId);
    expect(stored).toHaveLength(5);
    expect(stored.map((a) => [a.published_on, a.consulate_id, a.from_months, a.to_months]).sort()).toEqual(
      [
        ['2027-04-01', 'mumbai', 4, 2],
        ['2027-05-01', 'chennai', 3, 4],
        ['2027-05-01', 'new-delhi', 5, 3],
        ['2027-07-01', 'hyderabad', 4, 3],
        ['2027-07-01', 'mumbai', 2, 3],
      ].sort(),
    );
    for (const a of stored) expect(a.source).toBe('Example wait-time table (invented numbers)');
    // Checked independently: count the real differences between each pair of consecutive tables.
    let changes = 0;
    for (let i = 1; i < EXAMPLE_UPDATES; i++) {
      for (const c of SAMPLE_CONSULATES.filter((k) => k.country === 'India')) {
        const before = update(i - 1).rows.find((r) => r.consulateId === c.id && r.visaType === 'F-1')!.months;
        const after = update(i).rows.find((r) => r.consulateId === c.id && r.visaType === 'F-1')!.months;
        if (before !== after) changes += 1;
      }
    }
    expect(changes).toBe(5);
  });

  it('replaying the same updates again adds no duplicates', async () => {
    const w = await watching();
    for (let round = 0; round < 3; round++) {
      for (let i = 0; i < EXAMPLE_UPDATES; i++) await checkForUpdate(w.db, w.studentId, new SampleWaitTimes(i), w.clock.now());
    }
    expect(await listAlerts(w.db, w.studentId)).toHaveLength(5);
    // An update that was already compared says so and alerts nothing.
    const again = await checkForUpdate(w.db, w.studentId, new SampleWaitTimes(5), w.clock.now());
    expect(again).toMatchObject({ status: 'already_seen', alerts: [] });
    const older = await checkForUpdate(w.db, w.studentId, new SampleWaitTimes(2), w.clock.now());
    expect(older).toMatchObject({ status: 'already_seen', alerts: [] });
    expect(await listAlerts(w.db, w.studentId)).toHaveLength(5);
  });

  it('alerts for other consulates in the same country, and never for another country', async () => {
    const w = await watching('lagos', 'F-1');
    const all: string[] = [];
    for (let i = 0; i < EXAMPLE_UPDATES; i++) all.push(...(await checkForUpdate(w.db, w.studentId, new SampleWaitTimes(i), w.clock.now())).alerts.map((a) => a.message));
    expect(all).toEqual(['Lagos went from 6 months to 5 (example).', 'Abuja went from 5 months to 4 (example).']);
  });

  it('follows the visa type the student picked', async () => {
    const w = await watching('mumbai', 'J-1');
    const all: string[] = [];
    for (let i = 0; i < EXAMPLE_UPDATES; i++) all.push(...(await checkForUpdate(w.db, w.studentId, new SampleWaitTimes(i), w.clock.now())).alerts.map((a) => a.message));
    expect(all).toEqual(['Mumbai went from 3 months to 2 (example).', 'Kolkata went from 2 months to 1 (example).']);
  });

  it('no alert when the page fails to load, and the next good update is compared with the last good one', async () => {
    const w = await watching();
    await checkForUpdate(w.db, w.studentId, new SampleWaitTimes(0), w.clock.now());
    const failed = await checkForUpdate(w.db, w.studentId, new FakeSource({ ok: false, reason: 'The page timed out.' }), w.clock.now());
    expect(failed).toEqual({ status: 'load_failed', alerts: [], detail: 'The page timed out.' });
    const thrown = await checkForUpdate(
      w.db,
      w.studentId,
      {
        name: 'Broken source',
        live: false,
        latest: async () => {
          throw new Error('Connection refused');
        },
      },
      w.clock.now(),
    );
    expect(thrown).toEqual({ status: 'load_failed', alerts: [], detail: 'Connection refused' });
    expect(await listAlerts(w.db, w.studentId)).toHaveLength(0);
    expect((await getWatch(w.db, w.studentId))?.last_update?.publishedOn).toBe('2027-02-01');
    expect((await getWatch(w.db, w.studentId))?.alerts_stopped).toBe(false);
    expect((await listNotices(w.db, w.studentId)).map((n) => n.kind)).toEqual(['load_failed', 'load_failed']);
    // March was missed. April is compared with February: still exactly one alert for Mumbai.
    const next = await checkForUpdate(w.db, w.studentId, new SampleWaitTimes(2), w.clock.now());
    expect(next.alerts.map((a) => a.message)).toEqual(['Mumbai went from 4 months to 2 (example).']);
  });

  it('when the layout is not as expected, alerts stop and a notice is left instead of a guess', async () => {
    const w = await watching();
    await checkForUpdate(w.db, w.studentId, new SampleWaitTimes(0), w.clock.now());
    const odd = { ...(exampleRaw(2) as Record<string, unknown>), rows: [{ post: 'mumbai', visa: 'F-1', months: 'about two' }] };
    const r = await checkForUpdate(w.db, w.studentId, new FakeSource({ ok: true, raw: odd }), w.clock.now());
    expect(r.status).toBe('layout_changed');
    expect(r.alerts).toEqual([]);
    const watch = await getWatch(w.db, w.studentId);
    expect(watch?.alerts_stopped).toBe(true);
    expect(watch?.last_update?.publishedOn).toBe('2027-02-01');
    const notices = await listNotices(w.db, w.studentId);
    expect(notices.map((n) => n.kind)).toEqual(['layout_changed']);
    expect(notices[0].detail).toContain('did not look as expected');
    // Alerts stay stopped, even for a perfectly good update with a real change in it.
    const after = await checkForUpdate(w.db, w.studentId, new SampleWaitTimes(2), w.clock.now());
    expect(after.status).toBe('stopped');
    expect(await listAlerts(w.db, w.studentId)).toHaveLength(0);
    expect((await visaView(w.db, await getStudent(w.db, w.studentId), w.clock.now())).stopped).toContain('did not look as expected');
  });

  it('treats every kind of odd table as a layout change', () => {
    const good = exampleRaw(0) as { publishedOn: string; source: string; example: boolean; rows: { post: string; visa: string; months: number | null }[] };
    expect(parseUpdate(good).ok).toBe(true);
    const bad: unknown[] = [
      null,
      'a page of text',
      { ...good, rows: [] },
      { ...good, publishedOn: 'July 2027' },
      { ...good, publishedOn: '2027-02-30' },
      { ...good, rows: [{ post: 'mumbai', visa: 'F-1' }] },
      { ...good, rows: [{ post: 'mumbai', visa: 'F-1', months: -1 }] },
      { ...good, rows: [{ post: 'mumbai', visa: 'F-1', months: 2.5 }] },
      { ...good, rows: [{ post: 'mumbai', visa: 'F-1', days: 60 }] },
      { ...good, rows: [{ post: 'atlantis', visa: 'F-1', months: 2 }] },
      { ...good, rows: [...good.rows, { post: 'mumbai', visa: 'F-1', months: 9 }] },
      { ...good, extraColumn: true },
      { publishedOn: good.publishedOn, rows: good.rows },
    ];
    for (const raw of bad) expect(parseUpdate(raw).ok, JSON.stringify(raw)?.slice(0, 80)).toBe(false);
  });

  it('a real page would be read once a day at most', async () => {
    const w = await watching();
    const live = new FakeSource({ ok: true, raw: exampleRaw(0) }, true);
    expect((await checkForUpdate(w.db, w.studentId, live, w.clock.now())).status).toBe('baseline');
    live.next = { ok: true, raw: exampleRaw(2) };
    w.clock.advanceMinutes(60);
    expect((await checkForUpdate(w.db, w.studentId, live, w.clock.now())).status).toBe('too_soon');
    expect(live.calls).toBe(1);
    w.clock.advanceMinutes(24 * 60);
    expect((await checkForUpdate(w.db, w.studentId, live, w.clock.now())).status).toBe('alerted');
    expect(live.calls).toBe(2);
  });

  it('with no consulate picked there is nothing to check', async () => {
    world = await makeWorld();
    const source = new FakeSource({ ok: true, raw: exampleRaw(0) });
    expect((await checkForUpdate(world.db, world.studentId, source, world.clock.now())).status).toBe('no_watch');
    expect(source.calls).toBe(0);
    expect(await chooseConsulate(world.db, world.studentId, 'atlantis', 'F-1', world.clock.now(), TYPES)).toEqual({ ok: false, message: 'Pick a consulate from the list.' });
    expect(await chooseConsulate(world.db, world.studentId, 'mumbai', 'B-2', world.clock.now(), TYPES)).toEqual({ ok: false, message: 'Pick a visa type from the list.' });
  });

  it('the comparing code on its own: no earlier update, the same update, and a value that disappears', () => {
    const watch = { consulateId: 'mumbai', visaType: 'F-1' };
    expect(compareUpdates(null, update(2), watch)).toEqual([]);
    expect(compareUpdates(update(2), update(2), watch)).toEqual([]);
    expect(compareUpdates(update(3), update(2), watch)).toEqual([]);
    const gone: WaitTimeUpdate = { ...update(1), rows: update(1).rows.map((r) => (r.consulateId === 'mumbai' && r.visaType === 'F-1' ? { ...r, months: null } : r)) };
    expect(compareUpdates(update(0), gone, watch).map((a) => a.message)).toEqual(['Mumbai no longer shows a wait time (example). It was 4 months.']);
    expect(alertMessage('Mumbai', 4, 2, true)).toBe('Mumbai went from 4 months to 2 (example).');
    expect(alertMessage('Mumbai', 1, 2, false)).toBe('Mumbai went from 1 month to 2.');
    expect(alertMessage('Mumbai', null, 3, false)).toBe('Mumbai now shows a wait of 3 months.');
  });

  it('the screen plays the example updates one at a time through the same code', async () => {
    const w = await watching();
    const student = await getStudent(w.db, w.studentId);
    const messages: string[] = [];
    for (let i = 0; i < 6; i++) messages.push(...(await playNextExample(w.db, w.studentId, w.clock.now())).alerts.map((a) => a.message));
    expect(messages).toHaveLength(5);
    const done = await playNextExample(w.db, w.studentId, w.clock.now());
    expect(done).toMatchObject({ status: 'already_seen', played: 6 });
    const view = await visaView(w.db, student, w.clock.now());
    expect(view.examples).toEqual({ played: 6, total: 6 });
    expect(view.alerts).toHaveLength(5);
    expect(view.alerts[0].about).toBe('Official monthly estimate, not a live slot. Update dated July 1, 2027. Source: Example wait-time table (invented numbers).');
    for (const a of view.alerts) expect(a.message).toContain('(example)');
    // The followed page "changed" once in the example, and the notice only points at the page.
    expect(view.pageNotices).toEqual([{ id: expect.any(String), text: 'This page changed (example). Read it here.', title: 'Study in the States, for students (DHS)', url: 'https://studyinthestates.dhs.gov/students' }]);
  });
});

describe('visa checklist', () => {
  it('has the seven steps in order', () => {
    expect(VISA_STEPS.map((s) => s.id)).toEqual(['i20', 'sevis', 'ds160', 'fee', 'booking', 'documents', 'interview']);
  });

  it('links only to the three addresses that were checked, and names the other sites in plain text', () => {
    const links = VISA_STEPS.flatMap((s) => s.links.map((l) => l.url));
    expect(new Set(links)).toEqual(new Set(CHECKED_LINKS));
    expect(VISA_STEPS.filter((s) => s.unchecked).map((s) => [s.id, s.unchecked])).toEqual([
      ['ds160', 'ceac.state.gov'],
      ['fee', 'travel.state.gov'],
      ['booking', 'travel.state.gov'],
      ['documents', 'travel.state.gov'],
    ]);
    // No address has slipped into the wording of any step.
    for (const s of VISA_STEPS) expect(`${s.title} ${s.what}`).not.toMatch(/https?:|www\./);
    expect(FOLLOWED_PAGES.map((p) => p.url)).toEqual(['https://studyinthestates.dhs.gov/students']);
  });

  it('says what it cannot do and that it is not advice', () => {
    const text = NOT_ADVICE.join(' ');
    expect(text).toContain("can't show live interview slots");
    expect(text).toContain('monthly estimates');
    expect(text).toContain("university's international office");
    expect(VISA_STEPS.find((s) => s.id === 'booking')?.what).toContain('I never log in to it, refresh it or book on it, and I will never ask for that password.');
  });

  it('saves ticks, and unticks', async () => {
    world = await makeWorld();
    const { db, studentId } = world;
    const student = await getStudent(db, studentId);
    expect((await visaView(db, student, world.clock.now())).stepsDone).toBe(0);
    expect(await setStep(db, studentId, 'i20', true, world.clock.now())).toBe(true);
    expect(await setStep(db, studentId, 'sevis', true, world.clock.now())).toBe(true);
    expect(await setStep(db, studentId, 'not-a-step', true, world.clock.now())).toBe(false);
    let view = await visaView(db, student, world.clock.now());
    expect(view.steps.filter((s) => s.done).map((s) => s.id)).toEqual(['i20', 'sevis']);
    await setStep(db, studentId, 'i20', false, world.clock.now());
    view = await visaView(db, student, world.clock.now());
    expect(view.steps.filter((s) => s.done).map((s) => s.id)).toEqual(['sevis']);
  });
});

describe('visa date reminders', () => {
  const now = new Date('2027-07-15T16:00:00Z');

  it('an interview in Mumbai is stored as the right instant across the half-hour offset', () => {
    const r = checkDate({ kind: 'interview', date: '2027-08-02', time: '10:30', zone: 'home', note: '' }, ZONES);
    expect(r.ok && r.value.at?.toISOString()).toBe('2027-08-02T05:00:00.000Z');
    expect(r.ok && r.value.warning).toBeNull();
  });

  it('a program start in New York is shown in Mumbai time, in summer and after the clocks change', () => {
    const summer = checkDate({ kind: 'program_start', date: '2027-08-23', time: '9:00', zone: 'their', note: 'Orientation' }, ZONES);
    if (!summer.ok) throw new Error(summer.message);
    expect(summer.value.at?.toISOString()).toBe('2027-08-23T13:00:00.000Z');
    const shown = describeDate({ id: 'x', kind: 'program_start', on_date: summer.value.onDate, at_time: summer.value.atTime, tz: summer.value.tz, at: summer.value.at, note: summer.value.note }, ZONES, now);
    expect(shown).toEqual({ id: 'x', label: 'Program start', note: 'Orientation', mine: 'Monday, August 23, 2027, 6:30 PM Mumbai time', there: 'Monday, August 23, 2027, 9:00 AM in New York', when: 'in 39 days' });

    // Monday 8 November 2027 is the day after New York's clocks go back: the gap to Mumbai is an hour wider.
    const winter = checkDate({ kind: 'program_start', date: '2027-11-08', time: '09:00', zone: 'their', note: '' }, ZONES);
    if (!winter.ok) throw new Error(winter.message);
    expect(winter.value.at?.toISOString()).toBe('2027-11-08T14:00:00.000Z');
    const later = describeDate({ id: 'y', kind: 'program_start', on_date: winter.value.onDate, at_time: winter.value.atTime, tz: winter.value.tz, at: winter.value.at, note: '' }, ZONES, now);
    expect(later.mine).toBe('Monday, November 8, 2027, 7:30 PM Mumbai time');
    expect(later.there).toBe('Monday, November 8, 2027, 9:00 AM in New York');
  });

  it('a late evening in New York is the next day in Mumbai', () => {
    const r = checkDate({ kind: 'program_start', date: '2027-08-23', time: '21:15', zone: 'their', note: '' }, ZONES);
    if (!r.ok) throw new Error(r.message);
    const shown = describeDate({ id: 'z', kind: 'program_start', on_date: r.value.onDate, at_time: r.value.atTime, tz: r.value.tz, at: r.value.at, note: '' }, ZONES, now);
    expect(shown.mine).toBe('Tuesday, August 24, 2027, 6:45 AM Mumbai time');
    expect(shown.there).toBe('Monday, August 23, 2027, 9:15 PM in New York');
  });

  it('refuses a time that does not exist when the clocks go forward, and warns about one that happens twice', () => {
    const gap = checkDate({ kind: 'interview', date: '2027-03-14', time: '02:30', zone: 'their', note: '' }, ZONES);
    expect(gap).toEqual({ ok: false, message: '2:30 AM does not exist in New York on that day, because the clocks go forward. Check the time and try again.' });
    const twice = checkDate({ kind: 'interview', date: '2027-11-07', time: '01:30', zone: 'their', note: '' }, ZONES);
    expect(twice.ok && twice.value.warning).toBe('1:30 AM happens twice in New York that night, because the clocks go back. I used the first one.');
    expect(twice.ok && twice.value.at?.toISOString()).toBe('2027-11-07T05:30:00.000Z');
  });

  it('a date with no time stays the same calendar day', () => {
    const r = checkDate({ kind: 'document_expiry', date: '2028-03-06', time: '', zone: 'home', note: 'I-20 travel signature' }, ZONES);
    if (!r.ok) throw new Error(r.message);
    expect(r.value.at).toBeNull();
    const shown = describeDate({ id: 'd', kind: 'document_expiry', on_date: r.value.onDate, at_time: null, tz: r.value.tz, at: null, note: r.value.note }, ZONES, now);
    expect(shown).toMatchObject({ label: 'Document expiry', mine: 'Monday, March 6, 2028', there: '', when: 'in 235 days' });
  });

  it('checks what is typed, and keeps document numbers out of the note', () => {
    expect(checkDate({ kind: 'party', date: '2027-08-02', time: '', zone: 'home', note: '' }, ZONES)).toEqual({ ok: false, message: 'Choose what the date is for.' });
    expect(checkDate({ kind: 'interview', date: '', time: '', zone: 'home', note: '' }, ZONES)).toEqual({ ok: false, message: 'Pick the date.' });
    expect(checkDate({ kind: 'interview', date: '2027-02-30', time: '', zone: 'home', note: '' }, ZONES)).toEqual({ ok: false, message: 'That is not a real date.' });
    expect(checkDate({ kind: 'interview', date: '2027-08-02', time: '25:00', zone: 'home', note: '' }, ZONES)).toEqual({ ok: false, message: 'Give the time as hours and minutes, like 10:30, or leave it empty.' });
    expect(checkDate({ kind: 'interview', date: '2027-08-02', time: '', zone: 'moon', note: '' }, ZONES)).toEqual({ ok: false, message: 'Say whose time the date is in.' });
    expect(checkDate({ kind: 'document_expiry', date: '2028-03-06', time: '', zone: 'home', note: 'Passport number K7302915' }, ZONES)).toEqual({
      ok: false,
      message: "Don't put passport, visa or other document numbers in the note. Nothing was saved.",
    });
  });

  it('saved dates come back in date order', async () => {
    world = await makeWorld();
    const { db, studentId } = world;
    const student = await getStudent(db, studentId);
    for (const input of [
      { kind: 'program_start', date: '2027-08-23', time: '09:00', zone: 'their', note: '' },
      { kind: 'interview', date: '2027-08-02', time: '10:30', zone: 'home', note: '' },
      { kind: 'document_expiry', date: '2028-03-06', time: '', zone: 'home', note: '' },
    ]) {
      const c = checkDate(input, student);
      if (!c.ok) throw new Error(c.message);
      await addDate(db, studentId, c.value, world.clock.now());
    }
    const dates = await listDates(db, student, world.clock.now());
    expect(dates.map((d) => d.label)).toEqual(['Visa interview', 'Program start', 'Document expiry']);
    expect(dates[0]).toMatchObject({ mine: 'Monday, August 2, 2027, 10:30 AM Mumbai time', there: '', when: 'in 18 days' });
  });
});

describe('followed pages', () => {
  it('records one notice when a page changed, and nothing when it did not or could not be checked', async () => {
    world = await makeWorld();
    const { db, studentId } = world;
    expect(await checkPages(db, studentId, new SamplePageWatcher(0), world.clock.now())).toEqual([]);
    expect((await checkPages(db, studentId, new SamplePageWatcher(3), world.clock.now())).map((p) => p.id)).toEqual(['study-in-the-states']);
    const broken: PageWatcher = {
      name: 'Broken',
      live: false,
      check: async () => {
        throw new Error('offline');
      },
    };
    expect(await checkPages(db, studentId, broken, world.clock.now())).toEqual([]);
    const failing: PageWatcher = { name: 'Failing', live: false, check: async () => ({ ok: false, reason: 'timed out' }) };
    expect(await checkPages(db, studentId, failing, world.clock.now())).toEqual([]);
    expect((await listNotices(db, studentId)).map((n) => [n.kind, n.detail])).toEqual([['page_changed', 'study-in-the-states']]);
  });
});
