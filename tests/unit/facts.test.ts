import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { LOCKED_FACT_KEYS } from '@/core/playbooks/schema';
import { approveBrief, createJob } from '@/server/engine/handoff';
import { runUntil } from '@/server/engine/queue';
import { registerSimPerson } from '@/server/engine/sim';
import { conversationForJob, getFacts, getStudent, listMessages } from '@/server/engine/store';
import { addFact, assistantLine, checkFact, checkSettings, deleteEverything, deleteFact, describeDeleted, editFact, keyFor, limitsView, listFacts, LOCKED_REFUSAL, PASSWORD_REFUSAL, saveSettings, type SettingsInput } from '@/server/facts';
import { REGISTRAR_GOAL, SIM_REGISTRAR } from '@/server/sim/asha';
import { EXAMPLE_START, seedExample } from '@/server/sim/seed';
import { makeWorld, type World } from '../helpers/world';

const MORNING = new Date('2027-07-16T01:30:00Z'); // 7:00 AM Friday in Mumbai
const ALL_ON = { share: ['full_name', 'program', 'student_id'], agree: ['day', 'unofficial'], wake: ['place', 'before-wake'] };

const SETTINGS: SettingsInput = { firstName: 'Asha', pronoun: 'she', homeCity: 'Mumbai', homeTz: 'Asia/Kolkata', theirCity: 'New York', theirTz: 'America/New_York', wakeTime: '07:00', checkinTime: '21:00' };

let world: World | null = null;
afterEach(async () => {
  await world?.db.close();
  world = null;
});

async function factCount(w: World): Promise<number> {
  return (await w.db.one<{ n: number }>('SELECT COUNT(*)::int AS n FROM facts WHERE student_id = $1', [w.studentId]))!.n;
}

describe('my facts: see, add, change, delete', () => {
  it('lists every saved fact with what kind it is', async () => {
    world = await makeWorld();
    const facts = await listFacts(world.db, world.studentId);
    expect(facts.find((f) => f.key === 'program')).toMatchObject({ label: 'Program', value: 'MS in Management', kind: 'normal', kindLabel: 'Ordinary' });
    expect(facts.find((f) => f.key === 'student_id')).toMatchObject({ kind: 'student_id', kindLabel: 'Student ID' });
    expect(facts.length).toBe(await factCount(world));
  });

  it('adds a fact, and the agent can then be given it', async () => {
    world = await makeWorld();
    const before = await factCount(world);
    const r = await addFact(world.db, world.studentId, { label: 'Visa appointment date', value: 'Thursday, July 22', kind: 'normal' }, world.clock.now());
    expect(r).toMatchObject({ ok: true, value: { key: 'visa_appointment_date', kind: 'normal' } });
    expect(await factCount(world)).toBe(before + 1);
    expect((await getFacts(world.db, world.studentId)).find((f) => f.key === 'visa_appointment_date')?.value).toBe('Thursday, July 22');
  });

  it('will not add a second fact with the same name', async () => {
    world = await makeWorld();
    const r = await addFact(world.db, world.studentId, { label: 'Program', value: 'MBA', kind: 'normal' }, world.clock.now());
    expect(r).toEqual({ ok: false, message: 'You already have a fact called "Program". Change that one instead.' });
    expect((await getFacts(world.db, world.studentId)).find((f) => f.key === 'program')?.value).toBe('MS in Management');
  });

  it('changes a fact and keeps its key, and drops other spellings of the old value', async () => {
    world = await makeWorld();
    const r = await editFact(world.db, world.studentId, 'arrival_date', { label: 'Arrival date', value: 'August 12', kind: 'normal' }, world.clock.now());
    expect(r.ok).toBe(true);
    const fact = (await getFacts(world.db, world.studentId)).find((f) => f.key === 'arrival_date');
    expect(fact).toMatchObject({ value: 'August 12', aliases: [] });
  });

  it('can switch a fact between ordinary and student ID', async () => {
    world = await makeWorld();
    const r = await editFact(world.db, world.studentId, 'student_id', { label: 'Student ID number', value: 'N00000000', kind: 'normal' }, world.clock.now());
    expect(r).toMatchObject({ ok: true, value: { kind: 'normal' } });
    expect(await editFact(world.db, world.studentId, 'no_such_fact', { label: 'X', value: 'y', kind: 'normal' }, world.clock.now())).toEqual({ ok: false, message: 'That fact is no longer saved.' });
  });

  it('deletes a fact for good', async () => {
    world = await makeWorld();
    const before = await factCount(world);
    expect(await deleteFact(world.db, world.studentId, 'phone')).toBe(true);
    expect(await factCount(world)).toBe(before - 1);
    expect((await getFacts(world.db, world.studentId)).some((f) => f.key === 'phone')).toBe(false);
    expect(await deleteFact(world.db, world.studentId, 'phone')).toBe(false);
  });

  it('asks for a name and a value', () => {
    expect(checkFact({ label: ' ', value: 'x', kind: 'normal' })).toEqual({ ok: false, message: 'Give it a short name, like "Arrival date".' });
    expect(checkFact({ label: 'Program', value: '  ', kind: 'normal' })).toEqual({ ok: false, message: 'Type the fact itself.' });
    expect(checkFact({ label: 'Program', value: 'MBA', kind: 'locked' })).toEqual({ ok: false, message: 'Choose "Ordinary" or "Student ID".' });
    expect(keyFor('Arrival date')).toBe('arrival_date');
  });
});

describe('my facts: passport, visa, bank, card and government ID numbers are never stored', () => {
  const refused: [string, string][] = [
    ['Passport number', 'K7302915'],
    ['Passport', 'K7302915'],
    ['My travel document', 'Passport number K7302915'],
    ['Travel document', 'K7302915'],
    ['Visa number', 'AB7781203'],
    ['SEVIS ID', 'N0012345678'],
    ['School record', 'N0012345678'],
    ['SSN', '123-45-6789'],
    ['Tax details', '123-45-6789'],
    ['Social Security number', '123456789'],
    ['Aadhaar', '1234 5678 9012'],
    ['Home ID', '1234 5678 9012'],
    ['PAN', 'ABCDE1234F'],
    ['Tax card', 'ABCDE1234F'],
    ['Bank account', '004512345678'],
    ['Bank account number', '004512345678'],
    ['Money', 'account number 004512345678'],
    ['Money abroad', 'GB29NWBK60161331926819'],
    ['Card number', '4242 4242 4242 4242'],
    ['Payment', '4242 4242 4242 4242'],
    ['Card', '4242424242424242'],
    ['CVV', '123'],
    ["Driver's license number", 'D1234567'],
    ['Government ID', 'X99887766'],
    ['Visa scan', 'saved in my photos'],
  ];

  // One database for all of these: each case checks that nothing was added to it.
  let shared: World;
  beforeAll(async () => {
    shared = await makeWorld();
  });
  afterAll(async () => {
    await shared.db.close();
  });

  it.each(refused)('refuses "%s: %s" and stores nothing', async (label, value) => {
    const before = await factCount(shared);
    for (const kind of ['normal', 'student_id']) {
      const r = await addFact(shared.db, shared.studentId, { label, value, kind }, shared.clock.now());
      expect(r, `${label} as ${kind}`).toEqual({ ok: false, message: LOCKED_REFUSAL });
    }
    expect(await factCount(shared)).toBe(before);
    const stored = JSON.stringify(await shared.db.query('SELECT label, value FROM facts WHERE student_id = $1', [shared.studentId]));
    expect(stored).not.toContain(value);
  });

  it('refuses passwords, one-time codes and logins for any site, and stores nothing', async () => {
    world = await makeWorld();
    const before = await factCount(world);
    for (const [label, value] of [
      ['Booking site password', 'hunter2hunter2'],
      ['Visa portal login', 'asha.rao / hunter2'],
      ['Bank OTP', '482913'],
      ['ATM PIN', '4829'],
      ['Notes', 'my password is hunter2hunter2'],
    ]) {
      expect(await addFact(world.db, world.studentId, { label, value, kind: 'normal' }, world.clock.now()), label).toEqual({ ok: false, message: PASSWORD_REFUSAL });
    }
    expect(await factCount(world)).toBe(before);
    // A postal "PIN code" in India is an ordinary fact.
    expect(checkFact({ label: 'PIN code', value: '400050', kind: 'normal' }).ok).toBe(true);
  });

  it('refuses every key the playbooks treat as always locked', () => {
    for (const key of LOCKED_FACT_KEYS) {
      const label = key.replace(/_/g, ' ');
      expect(checkFact({ label, value: 'anything at all', kind: 'normal' }), key).toEqual({ ok: false, message: LOCKED_REFUSAL });
    }
  });

  it('refuses to change an ordinary fact into a locked number', async () => {
    world = await makeWorld();
    const r = await editFact(world.db, world.studentId, 'program', { label: 'Program', value: 'My SSN is 123-45-6789', kind: 'normal' }, world.clock.now());
    expect(r).toEqual({ ok: false, message: LOCKED_REFUSAL });
    expect((await getFacts(world.db, world.studentId)).find((f) => f.key === 'program')?.value).toBe('MS in Management');
  });

  it('still accepts ordinary facts that only sound close', () => {
    for (const [label, value] of [
      ['Visa appointment date', 'Thursday, July 22'],
      ['Student ID number', 'N00000000'],
      ['Phone number', '+91 98200 00000'],
      ['Home address', '14 Carter Road, Bandra West'],
      ['Budget', 'Up to $1,600 each'],
      ['Arrival date', 'August 10'],
      ['Bank I plan to use', 'Harbor Street Bank'],
    ]) {
      expect(checkFact({ label, value, kind: 'normal' }).ok, `${label}: ${value}`).toBe(true);
    }
  });
});

describe('my settings', () => {
  it('a changed pronoun changes the line in the messages the agent really sends', async () => {
    world = await makeWorld();
    const { db, ctx, studentId } = world;
    expect((await saveSettings(db, studentId, { ...SETTINGS, pronoun: 'they' })).ok).toBe(true);
    expect(await getStudent(db, studentId)).toMatchObject({ subject_pronoun: 'they', possessive_pronoun: 'their' });

    await registerSimPerson(db, SIM_REGISTRAR);
    const jobId = await createJob(ctx, { studentId, playbookId: 'university-office', goal: REGISTRAR_GOAL, answers: { backup: 'yes' } });
    world.clock.advanceMinutes(1);
    await approveBrief(ctx, jobId, ALL_ON);
    await runUntil(ctx, MORNING);

    const sent = (await listMessages(db, (await conversationForJob(db, jobId)).id)).filter((m) => m.direction === 'out' && m.author === 'assistant');
    expect(sent.map((m) => m.body)).toEqual([
      "It's N00000000, MS in Management. Thank you for confirming Monday. Sent by Asha's assistant while they are offline.",
      'Asha is asleep in Mumbai and will answer by 9 AM tomorrow your time. Sent by their assistant.',
    ]);
    expect(assistantLine('Asha', 'they')).toBe("Sent by Asha's assistant while they are offline.");
  });

  it('a changed first name and "he" are used too', async () => {
    world = await makeWorld();
    const { db, ctx, studentId } = world;
    expect((await saveSettings(db, studentId, { ...SETTINGS, firstName: 'Arjun', pronoun: 'he' })).ok).toBe(true);
    await registerSimPerson(db, SIM_REGISTRAR);
    const jobId = await createJob(ctx, { studentId, playbookId: 'university-office', goal: REGISTRAR_GOAL, answers: { backup: 'yes' } });
    world.clock.advanceMinutes(1);
    await approveBrief(ctx, jobId, ALL_ON);
    await runUntil(ctx, MORNING);
    const sent = (await listMessages(db, (await conversationForJob(db, jobId)).id)).filter((m) => m.direction === 'out' && m.author === 'assistant');
    expect(sent.map((m) => m.body)).toEqual([
      "It's N00000000, MS in Management. Thank you for confirming Monday. Sent by Arjun's assistant while he is offline.",
      'Arjun is asleep in Mumbai and will answer by 9 AM tomorrow your time. Sent by his assistant.',
    ]);
  });

  it('refuses a time zone that does not exist, and saves nothing', async () => {
    world = await makeWorld();
    const r = await saveSettings(world.db, world.studentId, { ...SETTINGS, homeTz: 'Mars/Olympus', homeCity: 'Olympus' });
    expect(r).toEqual({ ok: false, message: '"Mars/Olympus" is not a time zone I know. Use a name like Asia/Kolkata.' });
    expect(await getStudent(world.db, world.studentId)).toMatchObject({ home_tz: 'Asia/Kolkata', home_city: 'Mumbai' });
    expect(checkSettings({ ...SETTINGS, theirTz: '' })).toEqual({ ok: false, message: '"That" is not a time zone I know. Use a name like America/New_York.' });
  });

  it('accepts any real time zone, including ones that are not whole hours', async () => {
    world = await makeWorld();
    const r = await saveSettings(world.db, world.studentId, { ...SETTINGS, homeCity: 'Kathmandu', homeTz: 'Asia/Kathmandu', theirCity: 'London', theirTz: 'Europe/London', wakeTime: '6:30', checkinTime: '20:45' });
    expect(r.ok).toBe(true);
    expect(await getStudent(world.db, world.studentId)).toMatchObject({ home_tz: 'Asia/Kathmandu', home_city: 'Kathmandu', their_tz: 'Europe/London', their_city: 'London', wake_time: '06:30', checkin_time: '20:45' });
  });

  it('checks the name, the pronoun and the two times', () => {
    expect(checkSettings({ ...SETTINGS, firstName: '' })).toEqual({ ok: false, message: 'Type your first name, using letters only.' });
    expect(checkSettings({ ...SETTINGS, firstName: 'Asha <script>' }).ok).toBe(false);
    expect(checkSettings({ ...SETTINGS, pronoun: 'it' })).toEqual({ ok: false, message: 'Choose she, he or they.' });
    expect(checkSettings({ ...SETTINGS, wakeTime: '25:00' })).toEqual({ ok: false, message: 'Give your wake-up time as hours and minutes, like 07:00.' });
    expect(checkSettings({ ...SETTINGS, checkinTime: 'nine' })).toEqual({ ok: false, message: 'Give your check-in time as hours and minutes, like 21:00.' });
    expect(checkSettings({ ...SETTINGS, checkinTime: '07:00' })).toEqual({ ok: false, message: 'Your wake-up time and your check-in time need to be different.' });
  });
});

describe('the limits that always apply', () => {
  it('names the fixed limits and what each kind of job asks about first and never does', () => {
    const v = limitsView();
    expect(v.always.join(' ')).toContain('at most 4 messages');
    expect(v.always.join(' ')).toContain('at most 3 times');
    expect(v.always.join(' ')).toContain('passport, visa, bank, card or government ID numbers');
    const office = v.playbooks.find((p) => p.id === 'university-office');
    expect(office?.asksFirst).toEqual(['Anything about fees']);
    expect(office?.never.length).toBeGreaterThan(0);
    const bank = v.playbooks.find((p) => p.id === 'bank');
    expect(bank?.asksFirst).toEqual(['Anything about fees, deposits or balances']);
    const roommates = v.playbooks.find((p) => p.id === 'roommates');
    expect(roommates?.never.join(' ')).toContain('religion, caste, race, nationality, disability or sexual orientation');
    expect(roommates?.notes).toContain('This kind of job runs on a link you share yourself. I never post in your chats.');
  });
});

describe('delete everything', () => {
  it('leaves no rows for the student anywhere, and says what was deleted', async () => {
    world = await makeWorld(EXAMPLE_START);
    const { db, ctx, studentId } = world;
    // The whole example night: the bank job, the roommate link with its visitors, deadlines and reminders.
    await seedExample({ ...ctx, clock: world.clock });
    await registerSimPerson(db, SIM_REGISTRAR);
    world.clock.set(new Date('2027-07-15T16:00:00Z'));
    const jobId = await createJob(ctx, { studentId, playbookId: 'university-office', goal: REGISTRAR_GOAL, answers: { backup: 'yes' } });
    await approveBrief(ctx, jobId, ALL_ON);
    await runUntil(ctx, MORNING);

    const count = async (sql: string) => (await db.one<{ n: number }>(sql))!.n;
    // What is there before: the bank job, the roommate link and the registrar job at least
    // (the evening check-in may have prepared more), with their messages and the link's visitors.
    const before = {
      jobs: await count('SELECT COUNT(*)::int AS n FROM jobs'),
      conversations: await count('SELECT COUNT(*)::int AS n FROM conversations'),
      messages: await count('SELECT COUNT(*)::int AS n FROM messages'),
      facts: await count('SELECT COUNT(*)::int AS n FROM facts'),
      deadlines: await count('SELECT COUNT(*)::int AS n FROM deadlines'),
      visitors: await count('SELECT COUNT(*)::int AS n FROM link_visitors'),
    };
    expect(before.jobs).toBeGreaterThanOrEqual(3);
    expect(before.messages).toBeGreaterThan(5);
    expect(await count('SELECT COUNT(*)::int AS n FROM outbox')).toBeGreaterThan(2);
    expect(before.visitors).toBeGreaterThan(0);
    expect(before.facts).toBeGreaterThan(5);
    expect(before.deadlines).toBe(2);

    const deleted = await deleteEverything(db, studentId);
    // The numbers it reports are the numbers that were there.
    expect(deleted).toMatchObject({ jobs: before.jobs, conversations: before.conversations, messages: before.messages, facts: before.facts, deadlines: before.deadlines, linkVisitors: before.visitors });
    expect(describeDeleted(deleted).startsWith(`Deleted ${before.jobs} jobs, ${before.conversations} conversations, ${before.messages} messages, ${before.facts} facts, 2 deadlines`)).toBe(true);

    // Every table that has a student_id column is empty for this student.
    const tables = await db.query<{ table_name: string }>("SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'student_id' AND table_name <> 'students'");
    expect(tables.length).toBeGreaterThan(5);
    for (const { table_name } of tables) {
      expect(await count(`SELECT COUNT(*)::int AS n FROM "${table_name}" WHERE student_id = '${studentId}'`), table_name).toBe(0);
    }
    // And everything that hung off the jobs went with them.
    for (const table of ['jobs', 'conversations', 'messages', 'outbox', 'plan_versions', 'decision_log', 'items', 'blocked_drafts', 'lookups', 'links', 'link_visitors', 'link_answers']) {
      expect(await count(`SELECT COUNT(*)::int AS n FROM "${table}"`), table).toBe(0);
    }
    // Nothing of theirs is left in the queue, waiting or finished: finished jobs hold the words of messages.
    expect(await count('SELECT COUNT(*)::int AS n FROM queue')).toBe(0);
    // The student's name and time zones stay, so the app still opens.
    expect(await getStudent(db, studentId)).toMatchObject({ first_name: 'Asha', home_tz: 'Asia/Kolkata' });
    // A whole further day passes (the two daily check-ins still come round). Nothing comes back
    // and nothing is sent: no jobs, no messages, nothing in the outbox, no facts.
    await runUntil(ctx, new Date('2027-07-17T01:30:00Z'));
    for (const table of ['jobs', 'conversations', 'messages', 'outbox', 'facts', 'items', 'link_visitors']) {
      expect(await count(`SELECT COUNT(*)::int AS n FROM "${table}"`), `${table} a day later`).toBe(0);
    }
  });

  it('does nothing harmful when there is nothing to delete', async () => {
    world = await makeWorld();
    await world.db.query('DELETE FROM facts WHERE student_id = $1', [world.studentId]);
    const deleted = await deleteEverything(world.db, world.studentId);
    expect(deleted).toEqual({ jobs: 0, conversations: 0, messages: 0, facts: 0, deadlines: 0, linkVisitors: 0, other: 0 });
    expect(describeDeleted(deleted)).toBe('Deleted 0 jobs, 0 conversations, 0 messages, 0 facts and 0 deadlines.');
  });
});
