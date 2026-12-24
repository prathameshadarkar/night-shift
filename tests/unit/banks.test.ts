import { afterEach, describe, expect, it } from 'vitest';
import { directoryFor, findSampleBranch, locate } from '@/server/banks/directory';
import { addReport, listReports, NO_NUMBERS, validateReport } from '@/server/banks/reports';
import {
  ADDRESS_REFUSAL,
  askGoal,
  askHref,
  dayLabel,
  daysSince,
  isStale,
  looksLikeStreetAddress,
  readSsnAnswer,
  reportLine,
  sortBanks,
  ssnValue,
  summariseReports,
  type ReportView,
} from '@/server/banks/rules';
import { banksView, NOT_CONFIRMED, SAMPLE_FOOTER, sourceLine, websiteFact, type FactView } from '@/server/banks/view';
import { ts } from '@/server/db/client';
import { runUntil } from '@/server/engine/queue';
import { getStudent } from '@/server/engine/store';
import { ASHA_ID } from '@/server/sim/asha';
import { EXAMPLE_START, seedExample } from '@/server/sim/seed';
import { makeWorld, type World } from '../helpers/world';

const MUMBAI = 'Asia/Kolkata';
const HARBOR = 'brooklyn@harborstreetbank.example';
const EVENING = new Date('2027-07-15T15:30:00Z'); // Thursday 9:00 PM in Mumbai
const MORNING = new Date('2027-07-16T01:30:00Z'); // Friday 7:00 AM in Mumbai

let world: World | null = null;
afterEach(async () => {
  await world?.db.close();
  world = null;
});

/** The example evening, built the same way the app builds it. */
async function exampleEvening(): Promise<World> {
  const w = await makeWorld(EXAMPLE_START);
  await seedExample({ ...w.ctx, clock: w.clock });
  return w;
}

describe('bank finder: the area box', () => {
  it('takes a neighbourhood or a ZIP code', () => {
    for (const text of ['Downtown Brooklyn, 11201', '11201', 'Fort Greene', 'fort greene 11205', 'Brooklyn Heights']) {
      expect(looksLikeStreetAddress(text), text).toBe(false);
    }
    expect(locate('Downtown Brooklyn, 11201')).toMatchObject({ kind: 'area', area: { id: 'downtown-brooklyn' } });
    expect(locate('11205')).toMatchObject({ kind: 'area', area: { id: 'fort-greene' } });
  });

  it('refuses anything that reads like a street address', () => {
    for (const text of ['350 Jay Street, Brooklyn', '14 Carter Road, Bandra West', '221B Baker St', 'Apt 4B, Fort Greene', 'Flat no. 12, Downtown Brooklyn', '88 Dekalb Ave #5', 'Fort Greene, unit 3']) {
      expect(looksLikeStreetAddress(text), text).toBe(true);
    }
    expect(ADDRESS_REFUSAL).toContain('neighbourhood or a ZIP code');
  });

  it('says so when the place is in a country that is not covered yet', () => {
    expect(locate('Toronto, Canada')).toEqual({ kind: 'other_country', country: 'Canada' });
    expect(locate('Mumbai')).toEqual({ kind: 'other_country', country: 'India' });
    expect(locate('Somewhere else entirely')).toEqual({ kind: 'unknown' });
    expect(directoryFor('CA')).toBeNull();
    expect(directoryFor('us')?.country).toBe('US');
  });

  it('keeps country data behind one interface, and the only one tonight is a labelled sample', () => {
    const us = directoryFor('US')!;
    expect(us.sample).toBe(true);
    expect(us.areas().map((a) => a.label)).toEqual(['Downtown Brooklyn, 11201', 'Fort Greene, 11205']);
    expect(us.banksNear('downtown-brooklyn').map((b) => [b.bank.name, b.distanceMiles])).toEqual([
      ['Harbor Street Bank', 0.3],
      ['Union Ferry Bank', 0.5],
      ['Northline Bank', 0.9],
    ]);
    expect(us.banksNear('nowhere')).toEqual([]);
    expect(SAMPLE_FOOTER).toBe('Sample banks. We compare facts and never rank a "best" bank. Banks can\'t pay to appear.');
  });
});

describe('bank finder: sorting, never advising', () => {
  const banks = [
    { name: 'Harbor Street Bank', distance: 0.3, feeAmount: 0, ssnRank: 2 },
    { name: 'Union Ferry Bank', distance: 0.5, feeAmount: 12, ssnRank: 2 },
    { name: 'Northline Bank', distance: 0.9, feeAmount: 5, ssnRank: 1 },
  ];
  const names = (list: { name: string }[]) => list.map((b) => b.name);

  it('sorts by distance', () => {
    expect(names(sortBanks([...banks].reverse(), 'nearest'))).toEqual(['Harbor Street Bank', 'Union Ferry Bank', 'Northline Bank']);
  });

  it('sorts by monthly fee, with an unconfirmed fee last', () => {
    expect(names(sortBanks(banks, 'fee'))).toEqual(['Harbor Street Bank', 'Northline Bank', 'Union Ferry Bank']);
    const unknown = [{ ...banks[0], feeAmount: null }, banks[1], banks[2]];
    expect(names(sortBanks(unknown, 'fee'))).toEqual(['Northline Bank', 'Union Ferry Bank', 'Harbor Street Bank']);
  });

  it('sorts by the Social Security rule: yes, yes with a condition, not confirmed, no', () => {
    expect(names(sortBanks(banks, 'ssn'))).toEqual(['Northline Bank', 'Harbor Street Bank', 'Union Ferry Bank']);
    const confirmed = [{ ...banks[0], ssnRank: 0 }, { ...banks[1], ssnRank: 3 }, banks[2]];
    expect(names(sortBanks(confirmed, 'ssn'))).toEqual(['Harbor Street Bank', 'Northline Bank', 'Union Ferry Bank']);
  });

  it('does not change the list it was given', () => {
    const before = names(banks);
    sortBanks(banks, 'fee');
    expect(names(banks)).toEqual(before);
  });
});

describe('bank finder: every fact has a source and a date, or says "Not confirmed"', () => {
  const now = EVENING;
  const source = { label: 'their website', url: 'https://www.samplebank.example/fees', quote: 'The account costs $5 a month.', checkedOn: '2027-07-02', checks: 2 };

  it('shows a fact with an official source, its exact sentence and the day it was checked', () => {
    const f = websiteFact({ name: 'Sample Bank' }, { key: 'monthly_fee', value: '$5', source }, now, MUMBAI);
    expect(f).toMatchObject({ value: '$5', status: 'website', stale: false, day: 'July 2', sourceText: 'From their website, checked July 2, 2027.', quote: 'The account costs $5 a month.', sourceUrl: source.url, askHref: null });
  });

  it('says "Not confirmed" when there is no official source, and offers to ask', () => {
    const f = websiteFact({ name: 'Sample Bank' }, { key: 'ssn', value: '', source: null }, now, MUMBAI);
    expect(f.value).toBe(NOT_CONFIRMED);
    expect(f.status).toBe('not_confirmed');
    expect(f.askHref).toBe('/handoff?playbook=bank&goal=Ask%20Sample%20Bank%20if%20I%20can%20open%20a%20student%20account%20without%20a%20Social%20Security%20number.');
  });

  it('does not show a value that came with no source, whatever it says', () => {
    const f = websiteFact({ name: 'Sample Bank' }, { key: 'ssn', value: 'Yes, a friend said so', source: null }, now, MUMBAI);
    expect(f.value).toBe(NOT_CONFIRMED);
  });

  it('needs two checks that agree before a fact counts as confirmed', () => {
    const f = websiteFact({ name: 'Sample Bank' }, { key: 'monthly_fee', value: '$5', source: { ...source, checks: 1 } }, now, MUMBAI);
    expect(f.value).toBe(NOT_CONFIRMED);
    expect(f.sourceText).toBe('Only one check so far, so not confirmed yet.');
  });

  it('marks a fact checked more than 60 days ago as "may have changed"', () => {
    expect(daysSince('2027-07-02', new Date('2027-08-31T12:00:00Z'), MUMBAI)).toBe(60);
    expect(isStale('2027-07-02', new Date('2027-08-31T12:00:00Z'), MUMBAI)).toBe(false);
    expect(isStale('2027-07-02', new Date('2027-09-01T12:00:00Z'), MUMBAI)).toBe(true);
    const old = websiteFact({ name: 'Sample Bank' }, { key: 'monthly_fee', value: '$5', source: { ...source, checkedOn: '2027-05-01' } }, now, MUMBAI);
    expect(old.stale).toBe(true);
    expect(old.sourceText).toBe('From their website, checked May 1, 2027. May have changed.');
  });

  it('counts days in the student\'s own time zone', () => {
    // 7 PM UTC on 31 August is already 1 September in Mumbai.
    expect(daysSince('2027-07-02', new Date('2027-08-31T19:00:00Z'), MUMBAI)).toBe(61);
    expect(dayLabel('2027-07-02')).toBe('July 2');
    expect(dayLabel('2027-07-02', true)).toBe('July 2, 2027');
  });

  it('writes the line under the card from where the two facts really came from', () => {
    const fact = (over: Partial<FactView>): FactView => ({ key: 'monthly_fee', label: 'Monthly fee', value: '$5', status: 'website', stale: false, day: 'July 2', sourceText: '', quote: null, sourceUrl: null, sampleLink: true, askHref: null, ...over });
    const none = fact({ key: 'ssn', status: 'not_confirmed', day: null });
    expect(sourceLine(fact({}), fact({ key: 'ssn' }), reportLine(1))).toBe('From their website, July 2. 1 student report.');
    expect(sourceLine(fact({}), none, reportLine(0))).toBe('Fee from their website, July 2. No student reports yet.');
    expect(sourceLine(fact({}), fact({ key: 'ssn', status: 'branch', day: 'July 16' }), reportLine(3))).toBe('Confirmed by the branch on July 16. Fee from their website, July 2. 3 student reports.');
    expect(sourceLine(fact({ stale: true, day: 'May 1' }), none, reportLine(0))).toBe('Fee from their website, May 1. May have changed. No student reports yet.');
    expect(sourceLine(fact({ status: 'not_confirmed', day: null }), none, reportLine(0))).toBe('No official source yet. No student reports yet.');
  });
});

describe('bank finder: reading a branch\'s own answer about the Social Security number', () => {
  it('reads a yes, and the documents the same message says to bring', () => {
    const a = readSsnAnswer('Yes, you can open a student account without a Social Security number. Bring your passport and I-20. You will need a US phone number to finish opening the account. Tuesday 10 AM or Wednesday 2 PM?');
    expect(a).toEqual({ answer: 'yes', sentence: 'Yes, you can open a student account without a Social Security number.', documents: ['passport', 'I-20'] });
    expect(ssnValue(a!)).toBe('Yes, with passport and I-20');
  });

  it('reads the different ways a branch says yes or no', () => {
    expect(readSsnAnswer('A Social Security number is not required for our student account.')?.answer).toBe('yes');
    expect(readSsnAnswer('You do not need an SSN to apply.')?.answer).toBe('yes');
    expect(readSsnAnswer('Unfortunately we cannot open an account without a Social Security number.')?.answer).toBe('no');
    expect(readSsnAnswer('We require a Social Security number for all new accounts.')?.answer).toBe('no');
    expect(ssnValue(readSsnAnswer('We require a Social Security number for all new accounts.')!)).toBe('No, they ask for one');
    expect(ssnValue(readSsnAnswer('An SSN is not required.')!)).toBe('Yes');
  });

  it('leaves the fact unconfirmed when the message does not say, or only asks', () => {
    expect(readSsnAnswer('You are booked for Wednesday at 2 PM. See you then.')).toBeNull();
    expect(readSsnAnswer('Do you have a Social Security number?')).toBeNull();
    expect(readSsnAnswer('Our Social Security number policy is on our website.')).toBeNull();
  });
});

describe('bank finder: "confirmed by the branch" comes from the branch\'s own messages', () => {
  it('says "Not confirmed" before the branch answers, and offers to ask tonight', async () => {
    world = await exampleEvening();
    const student = await getStudent(world.db, ASHA_ID);
    expect(world.clock.now().toISOString()).toBe(EVENING.toISOString());
    const view = await banksView(world.db, student, world.clock.now());
    expect(view.sample).toBe(true);
    expect(view.area.label).toBe('Downtown Brooklyn, 11201'); // from the areas she told the app about
    expect(view.school).toBe('Northfield University');
    const harbor = view.banks.find((b) => b.id === 'harbor-street')!;
    expect(harbor.fee.value).toBe('None for students');
    expect(harbor.ssn.value).toBe('Not confirmed');
    expect(harbor.ssnRank).toBe(2);
    expect(harbor.sourceLine).toBe('Fee from their website, July 2. No student reports yet.');
    expect(harbor.ask).toEqual({ href: askHref('Harbor Street Bank', 'ssn'), about: 'Without an SSN' });
    expect(view.banks.map((b) => [b.name, b.distance, b.ssn.value])).toEqual([
      ['Harbor Street Bank', 0.3, 'Not confirmed'],
      ['Union Ferry Bank', 0.5, 'Not confirmed'],
      ['Northline Bank', 0.9, 'Yes, in person only'],
    ]);
  });

  it('after the branch answers overnight, shows its answer, the date in Mumbai and its exact sentence', async () => {
    world = await exampleEvening();
    const student = await getStudent(world.db, ASHA_ID);
    await runUntil(world.ctx, MORNING);
    const view = await banksView(world.db, student, world.clock.now());
    const harbor = view.banks.find((b) => b.id === 'harbor-street')!;
    expect(harbor.ssn).toMatchObject({
      value: 'Yes, with passport and I-20',
      status: 'branch',
      day: 'July 16',
      sourceText: 'Confirmed by the branch on July 16.',
      quote: 'Yes, you can open a student account without a Social Security number.',
      askHref: null,
    });
    expect(harbor.ssn.sourceUrl).toMatch(/^\/jobs\/job_[a-z0-9]+\/conversation$/);
    expect(harbor.sourceLine).toBe('Confirmed by the branch on July 16. Fee from their website, July 2. No student reports yet.');
    expect(harbor.ask).toBeNull();
    expect(harbor.ssnRank).toBe(0);
    // The other two banks did not write, so nothing about them changed.
    expect(view.banks.find((b) => b.id === 'union-ferry')!.ssn.value).toBe('Not confirmed');
    expect(view.banks.find((b) => b.id === 'union-ferry')!.ask?.href).toBe(askHref('Union Ferry Bank', 'ssn'));
    expect(view.banks.find((b) => b.id === 'northline')!.ssn.value).toBe('Yes, in person only');
  });

  it('never takes the word of an address that is not the branch, and the branch\'s latest answer wins', async () => {
    world = await exampleEvening();
    const { db } = world;
    const student = await getStudent(db, ASHA_ID);
    await runUntil(world.ctx, MORNING);
    const conv = await db.one<{ id: string }>('SELECT id FROM conversations WHERE lower(counterpart_address) = $1', [HARBOR]);
    const insert = (id: string, from: string, status: string, body: string, at: string) =>
      db.query(
        `INSERT INTO messages (id, conversation_id, direction, author, kind, from_address, to_address, body, idempotency_key, status, at)
         VALUES ($1, $2, 'in', $3, 'reply', $4, 'reply@in.night-shift.example', $5, $1, $6, $7)`,
        [id, conv!.id, status === 'received' ? 'counterpart' : 'unknown', from, body, status, ts(new Date(at))],
      );

    await insert('msg_stranger', 'accounts@harbor-street-bookings.example', 'set_aside', 'You need a Social Security number to open any account with us.', '2027-07-16T02:00:00Z');
    let harbor = (await banksView(db, student, new Date('2027-07-16T03:00:00Z'))).banks.find((b) => b.id === 'harbor-street')!;
    expect(harbor.ssn.value).toBe('Yes, with passport and I-20');

    await insert('msg_branch_later', HARBOR, 'received', 'A correction: unfortunately we cannot open an account without a Social Security number.', '2027-07-16T20:00:00Z');
    harbor = (await banksView(db, student, new Date('2027-07-16T21:00:00Z'))).banks.find((b) => b.id === 'harbor-street')!;
    expect(harbor.ssn).toMatchObject({ value: 'No, they ask for one', status: 'branch', day: 'July 17', quote: 'A correction: unfortunately we cannot open an account without a Social Security number.' });
    expect(harbor.ssnRank).toBe(3);
  });

  it('marks a branch answer older than 60 days as "may have changed"', async () => {
    world = await exampleEvening();
    const student = await getStudent(world.db, ASHA_ID);
    await runUntil(world.ctx, MORNING);
    const later = await banksView(world.db, student, new Date('2027-10-01T06:00:00Z'));
    const harbor = later.banks.find((b) => b.id === 'harbor-street')!;
    expect(harbor.ssn.stale).toBe(true);
    expect(harbor.ssn.sourceText).toBe('Confirmed by the branch on July 16. May have changed.');
    expect(harbor.sourceLine).toContain('May have changed.');
  });

  it('shows the other sample area with its own distances', async () => {
    world = await exampleEvening();
    const student = await getStudent(world.db, ASHA_ID);
    const view = await banksView(world.db, student, world.clock.now(), { areaId: 'fort-greene' });
    expect(view.area.label).toBe('Fort Greene, 11205');
    expect(sortBanks(view.banks, 'nearest').map((b) => [b.name, b.distance])).toEqual([
      ['Northline Bank', 0.4],
      ['Harbor Street Bank', 0.8],
      ['Union Ferry Bank', 1.2],
    ]);
  });

  it('lists every fact with a source, and "No data" for complaints rather than "no complaints"', async () => {
    world = await exampleEvening();
    const student = await getStudent(world.db, ASHA_ID);
    const view = await banksView(world.db, student, world.clock.now());
    for (const bank of view.banks) {
      expect(bank.facts.map((f) => f.label)).toEqual(['Monthly fee', 'Without an SSN', 'ID accepted', 'Opening before you arrive', 'Minimum balance', 'Receiving money from abroad']);
      for (const f of bank.facts) {
        if (f.status === 'not_confirmed') {
          expect(f.value).toBe('Not confirmed');
          expect(f.askHref, `${bank.name} ${f.label}`).toContain('/handoff?playbook=bank&goal=');
        } else {
          expect(f.quote, `${bank.name} ${f.label}`).toBeTruthy();
          expect(f.sourceUrl, `${bank.name} ${f.label}`).toBeTruthy();
          expect(f.day, `${bank.name} ${f.label}`).toBeTruthy();
        }
      }
      expect(bank.complaints).toBe('No data');
      expect(bank.sample).toBe(true);
    }
    const stale = view.banks.find((b) => b.id === 'northline')!.facts.find((f) => f.key === 'incoming_transfer')!;
    expect(stale.sourceText).toBe('From their website, checked May 1, 2027. May have changed.');
  });
});

describe('bank finder: ask them tonight', () => {
  it('writes a plain question the handoff screen can start from', () => {
    expect(askGoal('Union Ferry Bank', 'ssn')).toBe('Ask Union Ferry Bank if I can open a student account without a Social Security number.');
    expect(askHref('Union Ferry Bank', 'incoming_transfer')).toBe('/handoff?playbook=bank&goal=Ask%20Union%20Ferry%20Bank%20if%20I%20can%20receive%20money%20from%20abroad%20without%20paying%20a%20fee.');
  });

  it('can tell which sample branch a handoff is about', () => {
    expect(findSampleBranch(askGoal('Union Ferry Bank', 'ssn'))).toMatchObject({ name: 'Union Ferry Bank', address: 'dumbo@unionferrybank.example' });
    expect(findSampleBranch('Ask that branch, find out what documents I need.')).toBeNull();
  });
});

describe('bank finder: student reports', () => {
  const good = { school: 'Northfield University', branch: 'Downtown Brooklyn', documents: 'Passport and I-20', accepted: 'yes', howLong: '40 minutes', surprise: 'They asked for a US phone number.' };
  const report = (n: number, accepted: ReportView['accepted'] = 'yes'): ReportView => ({ id: `r${n}`, day: `July ${n}`, school: 'Northfield University', branch: 'Downtown Brooklyn', documents: 'Passport', accepted, howLong: '30 minutes', surprise: '' });

  it('starts empty and says so', async () => {
    world = await exampleEvening();
    const student = await getStudent(world.db, ASHA_ID);
    const view = await banksView(world.db, student, world.clock.now());
    for (const bank of view.banks) {
      expect(bank.reports).toMatchObject({ count: 0, line: 'No student reports yet.', mode: 'none', accepted: null, days: [] });
      expect(bank.sourceLine.endsWith('No student reports yet.')).toBe(true);
    }
  });

  it('shows the number and the dates every time', () => {
    expect(reportLine(0)).toBe('No student reports yet.');
    expect(reportLine(1)).toBe('1 student report.');
    expect(reportLine(3)).toBe('3 student reports.');
    expect(summariseReports([report(3), report(9)]).days).toEqual(['July 3', 'July 9']);
  });

  it('below five reports shows each one and adds nothing up', () => {
    const s = summariseReports([report(1), report(2, 'no'), report(3), report(4)]);
    expect(s.mode).toBe('individual');
    expect(s.accepted).toBeNull();
    expect(s.reports).toHaveLength(4);
  });

  it('from five reports up may say how many were accepted', () => {
    const s = summariseReports([report(1), report(2, 'no'), report(3), report(4, 'partly'), report(5)]);
    expect(s.mode).toBe('summary');
    expect(s.accepted).toEqual({ yes: 3, of: 5 });
  });

  it('saves a report and counts it on the card with its date', async () => {
    world = await exampleEvening();
    const { db } = world;
    const student = await getStudent(db, ASHA_ID);
    const checked = validateReport(good);
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    await addReport(db, { studentId: ASHA_ID, country: 'US', bankId: 'northline', report: checked.report, now: world.clock.now() });
    const reports = await listReports(db, 'US', 'northline', MUMBAI);
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({ day: 'July 15', school: 'Northfield University', documents: 'Passport and I-20', accepted: 'yes', howLong: '40 minutes' });
    const view = await banksView(db, student, world.clock.now());
    expect(view.banks.find((b) => b.id === 'northline')!.sourceLine).toBe('From their website, July 2. 1 student report.');
    expect(view.banks.find((b) => b.id === 'northline')!.reports.mode).toBe('individual');
    expect(view.banks.find((b) => b.id === 'harbor-street')!.reports.count).toBe(0);
  });

  it('asks for the six answers and keeps them short', () => {
    expect(validateReport({ ...good, branch: ' ' })).toEqual({ ok: false, message: 'Say which branch you went to.' });
    expect(validateReport({ ...good, documents: '' })).toEqual({ ok: false, message: 'Say which documents you used.' });
    expect(validateReport({ ...good, accepted: 'maybe' })).toEqual({ ok: false, message: 'Say whether your documents were accepted.' });
    expect(validateReport({ ...good, howLong: '' })).toEqual({ ok: false, message: 'Say roughly how long it took.' });
    expect(validateReport({ ...good, surprise: 'x'.repeat(401) })).toEqual({ ok: false, message: 'Keep each answer short.' });
    expect(validateReport({ ...good, surprise: '' }).ok).toBe(true);
  });

  it('refuses account, card and ID numbers', () => {
    for (const surprise of ['My account number is 004512345678.', 'Card 4242 4242 4242 4242 was declined.', 'They copied passport K7302915.', 'Routing 021000021 worked.', 'SSN 123-45-6789 was asked for.']) {
      expect(validateReport({ ...good, surprise }), surprise).toEqual({ ok: false, message: NO_NUMBERS });
    }
    expect(validateReport({ ...good, documents: 'Passport K7302915' })).toEqual({ ok: false, message: NO_NUMBERS });
    // Ordinary numbers are fine.
    expect(validateReport({ ...good, howLong: '2 visits, 45 minutes each', surprise: 'Opened with $25 on August 11, 2027.' }).ok).toBe(true);
  });
});
