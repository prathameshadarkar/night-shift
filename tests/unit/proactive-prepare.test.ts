// What each of the three settings really does at a check-in, and the one thing none of them
// ever does: send a message, share a fact or agree to anything without the student's approval.
//
// The example is the one from the designs: the bank said she needs a US phone number first.
// The phone playbook's words are complete ("Get your US phone number."), so in "Suggest" the
// agent drafts the plan and the first email ahead, through the same createJob the handoff
// screen uses. The draft stays "planned" until she looks it over and approves the limits.
import { afterEach, describe, expect, it } from 'vitest';
import { TestClock } from '@/core/clock';
import { LocalNotifier, LocalOutbox, SampleLookup } from '@/adapters/outside';
import { ScriptedModel } from '@/adapters/model/scripted';
import { openDb, type Db } from '@/server/db/client';
import { addConfirmedDeadline } from '@/server/deadlines';
import { approveBrief, createJob } from '@/server/engine/handoff';
import { runUntil } from '@/server/engine/queue';
import { getJob, getStudent, latestPlan, type Ctx } from '@/server/engine/store';
import { dismissSuggestion, lookAhead } from '@/server/proactive';
import { runCheckIn, unprepareAll } from '@/server/proactive/checkin';
import { ASHA, ASHA_ID, REGISTRAR_GOAL, seedStudent } from '@/server/sim/asha';
import { EXAMPLE_START, seedExample } from '@/server/sim/seed';

type World = { db: Db; clock: TestClock; ctx: Ctx & { clock: TestClock } };

let open: Db | null = null;
afterEach(async () => {
  await open?.close();
  open = null;
});

async function world(start: string): Promise<World> {
  const db = await openDb();
  open = db;
  const clock = new TestClock(start);
  return { db, clock, ctx: { db, clock, model: new ScriptedModel(), email: new LocalOutbox(), lookup: new SampleLookup(), notifier: new LocalNotifier(), pace: { replyMinutes: 2, holdMinutes: 1 } } };
}

/** A bank job that is done, where the branch said she needs a US phone number first. */
async function bankNeedsNumber(w: World, mode: 'wait' | 'suggest' | 'small'): Promise<void> {
  const now = w.clock.now();
  await seedStudent(w.db, now);
  await w.db.query('UPDATE students SET proactive_mode = $2 WHERE id = $1', [ASHA_ID, mode]);
  await w.db.query(
    `INSERT INTO jobs (id, student_id, playbook_id, title, goal, channel, status, summary, detail, brief, first_message, approved_at, created_at, updated_at)
     VALUES ('job_bank', $1, 'bank', 'Harbor Street Bank', 'Ask the branch.', 'email', 'done', 'Visit booked.', '{}'::jsonb, '{"mayShare":[],"mayAgree":[],"mustAsk":[],"wakeIf":[]}'::jsonb, 'Hello. Thank you, Asha', $2, $2, $2)`,
    [ASHA_ID, new Date(now.getTime() - 86_400_000).toISOString()],
  );
  await w.db.query("INSERT INTO dependencies (student_id, job_id, needs, needed_for, source, created_at) VALUES ($1, 'job_bank', 'a US phone number', 'Harbor Street Bank', 'They said so in their email.', $2)", [ASHA_ID, new Date(now.getTime() - 3_600_000).toISOString()]);
}

async function nothingLeft(db: Db): Promise<void> {
  expect(await db.query("SELECT 1 FROM messages WHERE direction = 'out'"), 'messages sent').toEqual([]);
  expect(await db.query('SELECT 1 FROM outbox'), 'emails delivered').toEqual([]);
  expect(await db.query("SELECT 1 FROM queue WHERE kind IN ('send_first', 'send', 'follow_up')"), 'sends waiting in the queue').toEqual([]);
}

describe('Suggest: the groundwork is done ahead, and nothing is sent', () => {
  it('drafts the plan and the first email for the top item, and "Look it over" opens it', async () => {
    const w = await world('2027-07-16T15:30:00Z'); // Friday 9 PM in Mumbai
    await bankNeedsNumber(w, 'suggest');
    const record = await runCheckIn(w.ctx, ASHA_ID, 'evening');
    expect(record.prepared).toHaveLength(1);
    const jobId = record.prepared[0].jobId;

    // A real job, made by the same createJob as the handoff screen: a plan with branches and a first email.
    const job = await getJob(w.db, jobId);
    expect(job.playbook_id).toBe('phone');
    expect(job.status).toBe('planned');
    expect(job.goal).toBe('Get your US phone number.');
    expect((await latestPlan(w.db, jobId)).steps.length).toBeGreaterThan(0);
    expect((job.first_message ?? '').length).toBeGreaterThan(20);
    // Not approved: no limits, no approval time. So nothing can be sent.
    expect(job.brief).toBeNull();
    expect(job.approved_at).toBeNull();
    await nothingLeft(w.db);

    const ahead = await lookAhead(w.db, await getStudent(w.db, ASHA_ID), w.clock.now());
    expect(ahead.tonight).toHaveLength(1);
    expect(ahead.tonight[0]).toMatchObject({ title: 'Get your US phone number', ready: 'Ready to go: the plan and the first email are drafted. Nothing sent yet.', href: `/jobs/${jobId}/plan` });
  });

  it('never drafts the same thing twice', async () => {
    const w = await world('2027-07-16T15:30:00Z');
    await bankNeedsNumber(w, 'suggest');
    const evening = await runCheckIn(w.ctx, ASHA_ID, 'evening');
    w.clock.advanceMinutes(10 * 60); // the next morning
    const morning = await runCheckIn(w.ctx, ASHA_ID, 'morning');
    expect(morning.prepared).toEqual(evening.prepared);
    expect(await w.db.query("SELECT id FROM jobs WHERE playbook_id = 'phone'")).toHaveLength(1);
  });

  it('"Not tonight" takes the draft away again, and it is drafted afresh when the suggestion comes back', async () => {
    const w = await world('2027-07-16T15:30:00Z');
    await bankNeedsNumber(w, 'suggest');
    const first = await runCheckIn(w.ctx, ASHA_ID, 'evening');
    const student = await getStudent(w.db, ASHA_ID);
    const ahead = await lookAhead(w.db, student, w.clock.now());
    await dismissSuggestion(w.db, student, ahead.tonight[0], w.clock.now(), 'snoozed');
    expect(await w.db.query("SELECT id FROM jobs WHERE playbook_id = 'phone'")).toEqual([]);
    expect((await lookAhead(w.db, student, w.clock.now())).tonight).toEqual([]);

    w.clock.advanceMinutes(24 * 60);
    const second = await runCheckIn(w.ctx, ASHA_ID, 'evening');
    expect(second.prepared).toHaveLength(1);
    expect(second.prepared[0].jobId).not.toBe(first.prepared[0].jobId);
    await nothingLeft(w.db);
  });

  it('once she approves the draft it is hers: the suggestion goes, and the job is never removed', async () => {
    const w = await world('2027-07-16T15:30:00Z');
    await bankNeedsNumber(w, 'suggest');
    const record = await runCheckIn(w.ctx, ASHA_ID, 'evening');
    const jobId = record.prepared[0].jobId;
    const proposed = (await getJob(w.db, jobId)).detail.proposed!;
    await approveBrief(w.ctx, jobId, { share: proposed.share.filter((c) => c.on).map((c) => c.id), agree: proposed.agree.map((c) => c.id), wake: proposed.wake.map((c) => c.id) });
    const student = await getStudent(w.db, ASHA_ID);
    expect((await lookAhead(w.db, student, w.clock.now())).tonight).toEqual([]);
    await unprepareAll(w.db, ASHA_ID);
    expect((await getJob(w.db, jobId)).status).toBe('running');
  });

  it('a deadline is written up as a handoff, not turned into a plan: she has to say what to ask', async () => {
    const w = await world('2027-07-15T15:30:00Z');
    await seedStudent(w.db, w.clock.now());
    await addConfirmedDeadline(w.db, { studentId: ASHA_ID, title: 'Transcript', dueAt: new Date('2027-07-16T21:00:00Z'), sourceTz: ASHA.their_tz, sourceSentence: 'Due Friday.', needsAnswerFrom: 'registrar', playbookId: 'university-office', now: w.clock.now() });
    const record = await runCheckIn(w.ctx, ASHA_ID, 'evening');
    expect(record.prepared).toEqual([]);
    expect(record.notPrepared).toBe('you have to say what to ask, so I wrote the handoff and left the plan for you');
    expect(await w.db.query('SELECT 1 FROM jobs')).toEqual([]);
    const ahead = await lookAhead(w.db, await getStudent(w.db, ASHA_ID), w.clock.now());
    expect(ahead.tonight[0].ready).toBe('Ready to go: I wrote the handoff for you. Nothing sent yet.');
    expect(decodeURIComponent(ahead.tonight[0].href ?? '')).toContain('goal=Ask the registrar about my transcript deadline.');
  });

  it('only the top item is drafted ahead', async () => {
    const w = await world('2027-07-15T15:30:00Z');
    await bankNeedsNumber(w, 'suggest');
    await addConfirmedDeadline(w.db, { studentId: ASHA_ID, title: 'Transcript', dueAt: new Date('2027-07-16T21:00:00Z'), sourceTz: ASHA.their_tz, sourceSentence: 'Due Friday.', needsAnswerFrom: 'registrar', playbookId: 'university-office', now: w.clock.now() });
    const record = await runCheckIn(w.ctx, ASHA_ID, 'evening');
    // The transcript due tomorrow is first, and it is a handoff. The phone number is second and is not drafted.
    expect(record.order[0]).toMatch(/^deadline:/);
    expect(record.prepared).toEqual([]);
    expect(await w.db.query("SELECT 1 FROM jobs WHERE playbook_id = 'phone'")).toEqual([]);
  });
});

describe('Wait for me: it looks at nothing and prepares nothing', () => {
  it('finds nothing, ranks nothing, drafts nothing', async () => {
    const w = await world('2027-07-16T15:30:00Z');
    await bankNeedsNumber(w, 'wait');
    const record = await runCheckIn(w.ctx, ASHA_ID, 'evening');
    expect(record).toMatchObject({ mode: 'wait', order: [], prepared: [], moved: [], rankedBy: 'Nobody: you asked me to wait for you' });
    expect(await w.db.query("SELECT 1 FROM jobs WHERE playbook_id = 'phone'")).toEqual([]);
    const ahead = await lookAhead(w.db, await getStudent(w.db, ASHA_ID), w.clock.now());
    expect(ahead.tonight).toEqual([]);
    expect(ahead.canWait).toEqual([]);
  });

  it('switching to it takes away drafts made earlier', async () => {
    const w = await world('2027-07-16T15:30:00Z');
    await bankNeedsNumber(w, 'suggest');
    await runCheckIn(w.ctx, ASHA_ID, 'evening');
    expect(await w.db.query("SELECT 1 FROM jobs WHERE playbook_id = 'phone'")).toHaveLength(1);
    await unprepareAll(w.db, ASHA_ID);
    expect(await w.db.query("SELECT 1 FROM jobs WHERE playbook_id = 'phone'")).toEqual([]);
    expect(await w.db.query('SELECT 1 FROM prepared_suggestions')).toEqual([]);
  });
});

describe('Small things: also keeps its own reminders in step', () => {
  it('drafts ahead like Suggest, and moves a reminder that fell behind its deadline', async () => {
    const w = await world('2027-07-16T15:30:00Z');
    await bankNeedsNumber(w, 'small');
    const id = await addConfirmedDeadline(w.db, { studentId: ASHA_ID, title: 'Visa documents', dueAt: new Date('2027-07-26T21:00:00Z'), sourceTz: ASHA.their_tz, sourceSentence: 'Due July 26.', needsAnswerFrom: null, playbookId: null, now: w.clock.now() });
    await w.db.query('UPDATE deadlines SET due_at = $2 WHERE id = $1', [id, '2027-08-02T21:00:00Z']);
    const record = await runCheckIn(w.ctx, ASHA_ID, 'evening');
    expect(record.prepared).toHaveLength(1);
    expect(record.moved).toHaveLength(1);
    const reminder = await w.db.one<{ remind_at: Date; moved_note: string }>('SELECT remind_at, moved_note FROM reminders WHERE deadline_id = $1', [id]);
    // 9 AM in Mumbai on Sunday 1 August, the day before the new date.
    expect(new Date(reminder!.remind_at).toISOString()).toBe('2027-08-01T03:30:00.000Z');
    expect(reminder!.moved_note).toBe('Moved to Sunday to follow your deadline, which is now Monday, August 2.');
    // Running it again moves nothing more.
    w.clock.advanceMinutes(10 * 60);
    expect((await runCheckIn(w.ctx, ASHA_ID, 'morning')).moved).toEqual([]);
    await nothingLeft(w.db);
  });
});

describe('the example night', () => {
  it('prepares nothing on Thursday evening, and drafts the phone plan at the Friday morning check-in, sending nothing', async () => {
    const w = await world(EXAMPLE_START);
    await seedExample(w.ctx);
    // Thursday 9 PM: the transcript deadline is first. It is a handoff, so no job is made.
    const thursday = await w.db.one<{ result: { order: string[]; prepared: unknown[] } }>('SELECT result FROM checkins WHERE student_id = $1 ORDER BY at LIMIT 1', [ASHA_ID]);
    expect(thursday!.result.order[0]).toMatch(/^deadline:/);
    expect(thursday!.result.prepared).toEqual([]);
    expect(await w.db.query("SELECT 1 FROM jobs WHERE status = 'planned'")).toEqual([]);

    // 9:30 PM: she hands off the registrar question herself, as on the screens, and approves the limits.
    w.clock.set('2027-07-15T16:00:00Z');
    const registrar = await createJob(w.ctx, { studentId: ASHA_ID, playbookId: 'university-office', goal: REGISTRAR_GOAL, answers: { backup: 'yes' } });
    w.clock.advanceMinutes(1);
    await approveBrief(w.ctx, registrar, { share: ['full_name', 'program', 'student_id'], agree: ['day', 'unofficial'], wake: ['place', 'before-wake'] });
    const before = await w.db.query<{ id: string }>("SELECT id FROM messages WHERE direction = 'out'");

    // The night passes. The bank answers and says she needs a US number. Friday 7 AM: the morning check-in.
    await runUntil(w.ctx, new Date('2027-07-16T01:30:00Z'));
    const student = await getStudent(w.db, ASHA_ID);
    const ahead = await lookAhead(w.db, student, w.clock.now());
    expect(ahead.tonight[0]).toMatchObject({ title: 'Get your US phone number', morning: 'The bank needs one to finish your account.' });
    expect(ahead.tonight[0].ready).toBe('Ready to go: the plan and the first email are drafted. Nothing sent yet.');
    const drafted = await w.db.query<{ id: string; status: string; approved_at: Date | null }>("SELECT id, status, approved_at FROM jobs WHERE playbook_id = 'phone'");
    expect(drafted).toHaveLength(1);
    expect(drafted[0]).toMatchObject({ status: 'planned', approved_at: null });
    // The only messages sent overnight belong to the jobs she approved herself (the bank).
    const sent = await w.db.query<{ job_id: string }>("SELECT c.job_id FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE m.direction = 'out' AND c.job_id = $1", [drafted[0].id]);
    expect(sent).toEqual([]);
    expect((await w.db.query("SELECT id FROM messages WHERE direction = 'out'")).length).toBeGreaterThanOrEqual(before.length);
  });
});
