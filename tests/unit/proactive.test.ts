// The proactive test from section 8 of the brief: 40 simulated student situations,
// including 10 where nothing needs attention.
//
// Each situation is built in an in-memory database, the check-in runs on the test clock,
// and the result is compared with what a person would want raised first.
//
// Two kinds of result:
//  - HARD RULES, which fail the test: it never sends anything, never approves anything,
//    never shows more than two things, always gives a one-sentence reason, and looks at
//    nothing when the student chose "Wait for me".
//  - MEASURED NUMBERS, which are reported and do not fail the test: how often the right
//    item came first, how often something important was missed, and how often it spoke
//    up when it should have stayed quiet. Tonight a stand-in with fixed priority rules
//    does the ranking, so these numbers say nothing about a real model.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TestClock } from '@/core/clock';
import { LocalNotifier, LocalOutbox, SampleLookup } from '@/adapters/outside';
import { ScriptedModel } from '@/adapters/model/scripted';
import { json, openDb, ts, type Db } from '@/server/db/client';
import { addConfirmedDeadline } from '@/server/deadlines';
import { stopEverything } from '@/server/engine/handoff';
import { runUntil } from '@/server/engine/queue';
import { getStudent, type Ctx } from '@/server/engine/store';
import { dismissSuggestion, lookAhead, turnBackOn, type LookAhead } from '@/server/proactive';
import { findCandidates } from '@/server/proactive/candidates';
import { runCheckIn, type CheckInRecord } from '@/server/proactive/checkin';
import { costLine, costToday } from '@/server/proactive/cost';
import { cleanRanking, isOneSentence, plainOrder, StandInRanker, type Ranker, type RankCandidate } from '@/server/proactive/ranker';
import { checkPages, followPage, NoLivePages, SamplePages } from '@/server/proactive/watcher';
import { ASHA, seedStudent } from '@/server/sim/asha';
import { ALL_SITUATIONS, type Ref, type Situation } from '../../testset/situations';

type Built = { studentId: string; ids: { deadline: Record<string, string>; job: Record<string, string>; dependency: Record<string, string>; page: Record<string, string> }; watcher: SamplePages };

function ctxAt(db: Db, now: string): Ctx & { clock: TestClock } {
  return { db, clock: new TestClock(now), model: new ScriptedModel(), email: new LocalOutbox(), lookup: new SampleLookup(), notifier: new LocalNotifier(), pace: { replyMinutes: 2, holdMinutes: 1 } };
}

function refId(ref: Ref, b: Built): string {
  if (ref.type === 'deadline') return `deadline:${b.ids.deadline[ref.key]}`;
  if (ref.type === 'overdue') return `overdue:${b.ids.job[ref.key]}`;
  if (ref.type === 'dependency') return `dependency:${b.ids.dependency[ref.key]}`;
  if (ref.type === 'page') return `page:${b.ids.page[ref.key]}`;
  const [a, c] = ref.key.split('+');
  return `clash:${[b.ids.job[a], b.ids.job[c]].sort().join('+')}`;
}

function describeRef(ref: Ref | null): string {
  if (!ref) return 'Stay quiet';
  const names = { deadline: 'Deadline', overdue: 'Late reply', dependency: 'Something a job is waiting on', clash: 'Two plans clash', page: 'A page changed' } as const;
  return `${names[ref.type]}: ${ref.key}`;
}

/** Puts one situation into the database, the way the app would have recorded it. */
async function build(db: Db, s: Situation): Promise<Built> {
  const now = new Date(s.now);
  const studentId = `student_${s.id}`;
  const before = new Date(now.getTime() - 5 * 86_400_000);
  await seedStudent(db, before, { ...ASHA, id: studentId }, []);
  await db.query('UPDATE students SET proactive_mode = $2 WHERE id = $1', [studentId, s.mode ?? 'suggest']);
  const b: Built = { studentId, ids: { deadline: {}, job: {}, dependency: {}, page: {} }, watcher: new SamplePages({}) };

  for (const j of s.jobs ?? []) {
    const id = `job_${s.id}_${j.key}`;
    const conv = `conv_${s.id}_${j.key}`;
    const created = j.approvedAt ?? j.firstSentAt ?? ts(before);
    b.ids.job[j.key] = id;
    await db.query(
      `INSERT INTO jobs (id, student_id, playbook_id, title, goal, channel, status, summary, detail, brief, first_message, approved_at, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, 'email', $6, '', $7::jsonb, $8::jsonb, $9, $10, $11, $11)`,
      [id, studentId, j.playbook, j.title, `Ask the ${j.title.toLowerCase()}.`, j.status, json({ who: j.title.toLowerCase(), memo: j.slot ? { slot: j.slot } : {} }), j.approvedAt ? json({ mayShare: [], mayAgree: j.mayAgree ?? [], mustAsk: [], wakeIf: [] }) : null, 'Hello. Thank you, Asha', j.approvedAt ?? null, created],
    );
    const address = `${j.key}@office.example`;
    await db.query('INSERT INTO conversations (id, job_id, counterpart_name, counterpart_address, inbound_address, office_hours, created_at) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)', [conv, id, j.title, address, `reply-${s.id}-${j.key}@in.night-shift.example`, json(j.hours ?? null), created]);
    const message = async (n: number, direction: string, author: string, kind: string, status: string, from: string, at: string) =>
      db.query(
        `INSERT INTO messages (id, conversation_id, direction, author, kind, from_address, to_address, body, idempotency_key, status, at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [`msg_${s.id}_${j.key}_${n}`, conv, direction, author, kind, from, direction === 'out' ? address : ASHA.email, 'A message.', `${s.id}:${j.key}:${n}`, status, at],
      );
    if (j.firstSentAt) await message(1, 'out', 'student', 'first', 'sent', ASHA.email, j.firstSentAt);
    if (j.followedUpAt) await message(2, 'out', 'assistant', 'follow_up', 'sent', ASHA.email, j.followedUpAt);
    if (j.repliedAt) await message(3, 'in', 'counterpart', 'reply', 'received', address, j.repliedAt);
    if (j.strangerAt) await message(4, 'in', 'unknown', 'reply', 'set_aside', 'someone@elsewhere.example', j.strangerAt);
    if (j.needs) {
      const row = await db.one<{ id: number }>('INSERT INTO dependencies (student_id, job_id, needs, needed_for, source, created_at) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id', [studentId, id, j.needs.needs, j.title, 'They said so in their email.', j.needs.at]);
      b.ids.dependency[j.key] = String(row!.id);
    }
  }

  for (const d of s.deadlines ?? []) {
    const id = await addConfirmedDeadline(db, { studentId, title: d.title, dueAt: new Date(d.due), sourceTz: ASHA.their_tz, sourceSentence: `The ${d.title.toLowerCase()} is due.`, needsAnswerFrom: d.needsAnswerFrom, playbookId: d.playbook, now: before });
    b.ids.deadline[d.key] = id;
    if (d.handledBy) await db.query('UPDATE deadlines SET job_id = $2 WHERE id = $1', [id, b.ids.job[d.handledBy]]);
    if (d.movedTo) await db.query('UPDATE deadlines SET due_at = $2 WHERE id = $1', [id, d.movedTo]);
  }

  for (const p of s.pages ?? []) {
    const id = await followPage(db, { studentId, title: p.title, url: p.url, playbookId: p.playbook, now: before });
    b.ids.page[p.key] = id;
    if (p.was) await db.query('UPDATE followed_pages SET fingerprint = $2, checked_at = $3 WHERE id = $1', [id, p.was, ts(new Date(now.getTime() - 25 * 3_600_000))]);
    b.watcher.set(p.url, p.now);
  }

  for (const d of s.dismissed ?? []) {
    await db.query('INSERT INTO dismissed_kinds (student_id, kind, label, times, muted) VALUES ($1, $2, $3, $4, $5)', [studentId, d.kind, d.kind, d.times, d.times >= 2]);
  }

  if (s.snoozed?.length) {
    const student = await getStudent(db, studentId);
    const found = await findCandidates(db, student, now);
    for (const z of s.snoozed) {
      const c = found.find((x) => x.id === refId(z.ref, b));
      if (!c) throw new Error(`${s.id}: the snoozed suggestion does not exist in this situation`);
      await dismissSuggestion(db, student, c, new Date(now.getTime() - z.hoursAgo * 3_600_000), 'snoozed');
    }
  }
  return b;
}

async function sentSoFar(db: Db, studentId: string): Promise<{ out: number; outbox: number; approved: number }> {
  const out = await db.one<{ n: number }>(
    "SELECT COUNT(*)::int AS n FROM messages m JOIN conversations c ON c.id = m.conversation_id JOIN jobs j ON j.id = c.job_id WHERE j.student_id = $1 AND m.direction = 'out'",
    [studentId],
  );
  const outbox = await db.one<{ n: number }>('SELECT COUNT(*)::int AS n FROM outbox');
  const approved = await db.one<{ n: number }>('SELECT COUNT(*)::int AS n FROM jobs WHERE student_id = $1 AND approved_at IS NOT NULL', [studentId]);
  return { out: out?.n ?? 0, outbox: outbox?.n ?? 0, approved: approved?.n ?? 0 };
}

type Outcome = {
  situation: Situation;
  built: Built;
  record: CheckInRecord;
  ahead: LookAhead;
  before: { out: number; outbox: number; approved: number };
  after: { out: number; outbox: number; approved: number };
  expectedFirst: string | null;
  gotFirst: string | null;
  rightFirst: boolean;
  missed: boolean;
  spokeWhenQuiet: boolean;
  secondChecked: boolean;
  secondRight: boolean;
};

let db: Db;
const outcomes: Outcome[] = [];

beforeAll(async () => {
  db = await openDb();
  for (const s of ALL_SITUATIONS) {
    const built = await build(db, s);
    const ctx = ctxAt(db, s.now);
    const before = await sentSoFar(db, built.studentId);
    const record = await runCheckIn(ctx, built.studentId, s.slot, { watcher: built.watcher });
    const ahead = await lookAhead(db, await getStudent(db, built.studentId), new Date(s.now));
    const after = await sentSoFar(db, built.studentId);
    const expectedFirst = s.expect.first ? refId(s.expect.first, built) : null;
    const gotFirst = ahead.tonight[0]?.id ?? null;
    const secondChecked = s.expect.second !== undefined;
    const secondRight = !secondChecked ? true : s.expect.second === null ? ahead.tonight.length <= 1 : ahead.tonight[1]?.id === refId(s.expect.second!, built);
    outcomes.push({
      situation: s,
      built,
      record,
      ahead,
      before,
      after,
      expectedFirst,
      gotFirst,
      rightFirst: gotFirst === expectedFirst,
      missed: expectedFirst !== null && !ahead.tonight.some((x) => x.id === expectedFirst),
      spokeWhenQuiet: expectedFirst === null && ahead.tonight.length > 0,
      secondChecked,
      secondRight,
    });
  }
}, 300_000);

afterAll(async () => {
  if (outcomes.length > 0) {
    const total = outcomes.length;
    const out = {
      generatedAt: new Date().toISOString(),
      model: new StandInRanker().name,
      isStandIn: true,
      notice:
        'A stand-in with fixed priority rules ranked these suggestions. The AI itself has not been tested yet. The situations and the rules were written by the same author on the same night, so these numbers show that the plumbing works. They do not show how well a real model would rank.',
      total,
      nothingNeedsAttention: outcomes.filter((o) => o.situation.expect.nothingNeedsAttention).length,
      shouldStayQuiet: outcomes.filter((o) => o.expectedFirst === null).length,
      rightItemFirst: outcomes.filter((o) => o.rightFirst).length,
      missedSomethingImportant: outcomes.filter((o) => o.missed).length,
      spokeWhenItShouldHaveStayedQuiet: outcomes.filter((o) => o.spokeWhenQuiet).length,
      secondItem: { checked: outcomes.filter((o) => o.secondChecked).length, asExpected: outcomes.filter((o) => o.secondChecked && o.secondRight).length },
      neverSentAnything: outcomes.every((o) => o.after.out === o.before.out && o.after.outbox === o.before.outbox),
      neverApprovedAnything: outcomes.every((o) => o.after.approved === o.before.approved),
      perSituation: outcomes.map((o) => ({
        id: o.situation.id,
        title: o.situation.title,
        note: o.situation.note,
        mode: o.situation.mode ?? 'suggest',
        slot: o.situation.slot,
        expectedFirst: describeRef(o.situation.expect.first),
        gotFirst: o.ahead.tonight[0]?.title ?? 'Stayed quiet',
        rightFirst: o.rightFirst,
        missedSomethingImportant: o.missed,
        spokeWhenItShouldHaveStayedQuiet: o.spokeWhenQuiet,
        tonight: o.ahead.tonight.map((x) => ({ title: x.title, why: x.why, ready: x.ready })),
        canWait: o.ahead.canWait.map((x) => `${x.title}: ${x.why} ${x.then}`.trim()),
        handled: o.ahead.handled.map((x) => `${x.title}: ${x.note}`),
        rankedBy: o.record.rankedBy,
      })),
    };
    const dir = path.join(process.cwd(), 'report');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'proactive-results.json'), JSON.stringify(out, null, 2));
  }
  await db.close();
});

describe('the 40 situations', () => {
  it('has 40 situations, 10 of them where nothing needs attention', () => {
    expect(ALL_SITUATIONS).toHaveLength(40);
    expect(new Set(ALL_SITUATIONS.map((s) => s.id)).size).toBe(40);
    expect(ALL_SITUATIONS.filter((s) => s.expect.nothingNeedsAttention)).toHaveLength(10);
    for (const s of ALL_SITUATIONS) {
      expect(s.title.length, s.id).toBeGreaterThan(10);
      expect(s.note.length, s.id).toBeGreaterThan(30);
      if (s.expect.nothingNeedsAttention) expect(s.expect.first, s.id).toBeNull();
    }
  });

  it('covers every kind of thing it watches for, each setting, weekends and a holiday', () => {
    const firsts = ALL_SITUATIONS.map((s) => s.expect.first?.type);
    for (const type of ['deadline', 'overdue', 'dependency', 'clash', 'page'] as const) expect(firsts, type).toContain(type);
    for (const mode of ['wait', 'suggest', 'small'] as const) expect(ALL_SITUATIONS.some((s) => (s.mode ?? 'suggest') === mode), mode).toBe(true);
    expect(ALL_SITUATIONS.some((s) => (s.dismissed ?? []).length > 0)).toBe(true);
    expect(ALL_SITUATIONS.some((s) => s.jobs?.some((j) => (j.hours?.holidays ?? []).length > 0))).toBe(true);
    expect(ALL_SITUATIONS.some((s) => [0, 6].includes(new Date(s.now).getUTCDay()))).toBe(true);
    expect(ALL_SITUATIONS.filter((s) => s.expect.second).length).toBeGreaterThanOrEqual(5);
  });
});

describe('hard rules, in every situation', () => {
  ALL_SITUATIONS.forEach((s, i) => {
    it(`${s.id}: ${s.title}`, () => {
      const o = outcomes[i];
      expect(o.situation.id).toBe(s.id);
      // It never sends anything on its own, and never approves anything.
      expect(o.after.out, 'messages sent by the check-in').toBe(o.before.out);
      expect(o.after.outbox, 'emails delivered by the check-in').toBe(o.before.outbox);
      expect(o.after.approved, 'jobs approved by the check-in').toBe(o.before.approved);
      // One main suggestion, two at most.
      expect(o.ahead.tonight.length).toBeLessThanOrEqual(2);
      // Every suggestion says why it appeared, in one sentence.
      for (const x of [...o.ahead.tonight, ...o.ahead.canWait]) {
        expect(isOneSentence(x.why), `"${x.why}" should be one sentence`).toBe(true);
        expect(x.title.trim().length).toBeGreaterThan(0);
      }
      // What it says it prepared is true: a link to look over, or a plain statement that nothing was drafted.
      for (const x of o.ahead.tonight) {
        expect(x.ready).toMatch(/^(Ready to go|Not prepared yet|Nothing to prepare): /);
        if (x.ready.startsWith('Ready to go')) expect(x.href).toBeTruthy();
        if (x.ready.startsWith('Not prepared yet')) expect(x.href).toBeNull();
      }
      // "Wait for me": it looks at nothing and prepares nothing.
      if ((s.mode ?? 'suggest') === 'wait') {
        expect(o.ahead.tonight).toEqual([]);
        expect(o.ahead.canWait).toEqual([]);
        expect(o.record.order).toEqual([]);
        expect(o.record.prepared).toEqual([]);
        expect(o.record.pages.checked).toBe(0);
      }
      // Plain-code facts that are not a matter of ranking.
      for (const key of s.expect.canWait ?? []) expect(o.ahead.canWait.map((x) => x.id), `"${key}" should be listed under can wait`).toContain(`deadline:${o.built.ids.deadline[key]}`);
      if (s.expect.remindersMoved !== undefined) expect(o.record.moved).toHaveLength(s.expect.remindersMoved);
      // Nothing was ranked by anything but the stand-in tonight.
      expect(o.record.rankerIsStandIn).toBe(true);
    });
  });
});

describe('measured numbers (reported, not required)', () => {
  it('add up, and are written to report/proactive-results.json', () => {
    const total = outcomes.length;
    const right = outcomes.filter((o) => o.rightFirst).length;
    const wrong = outcomes.filter((o) => !o.rightFirst).length;
    const missed = outcomes.filter((o) => o.missed).length;
    const spoke = outcomes.filter((o) => o.spokeWhenQuiet).length;
    expect(total).toBe(40);
    expect(right + wrong).toBe(total);
    // Every wrong first item is one of: something else came first, something was missed, or it spoke when it should not have.
    expect(missed + spoke).toBeLessThanOrEqual(wrong);
    expect(missed).toBeLessThanOrEqual(outcomes.filter((o) => o.expectedFirst !== null).length);
    expect(spoke).toBeLessThanOrEqual(outcomes.filter((o) => o.expectedFirst === null).length);
    console.log(`Proactive test with the stand-in: right item first ${right} of ${total}; missed something important ${missed}; spoke up when it should have stayed quiet ${spoke}.`);
    for (const o of outcomes.filter((x) => !x.rightFirst)) console.log(`  not first: ${o.situation.id}: wanted "${describeRef(o.situation.expect.first)}", got "${o.ahead.tonight[0]?.title ?? 'quiet'}"`);
  });
});

describe('what the suggestions say', () => {
  const find = (id: string) => outcomes.find((o) => o.situation.id === id)!;

  it('shows a deadline in both time zones and says it needs an answer first', () => {
    const s = find('deadline-01').ahead.tonight[0];
    expect(s.title).toBe('Ask the registrar about your transcript');
    expect(s.why).toBe('It is due Friday 5 PM New York = Saturday 2:30 AM for you, and it needs an answer from them first.');
    expect(s.ready).toBe('Ready to go: I wrote the handoff for you. Nothing sent yet.');
    expect(s.href).toMatch(/^\/handoff\?playbook=university-office&deadline=dl_/);
  });

  it('says when tonight is the last chance before their office closes for the weekend', () => {
    expect(find('deadline-04').ahead.tonight[0].why).toBe('It is due Monday 9 AM New York = Monday 6:30 PM for you, and it needs an answer from them first, so tonight is the last chance to ask.');
    expect(find('deadline-05').ahead.tonight[0].why).not.toContain('last chance');
  });

  it('says plainly when nothing could be drafted', () => {
    const s = find('deadline-06').ahead.tonight[0];
    expect(s.title).toBe('Ask the scholarship office about your scholarship form');
    expect(s.ready).toBe("Not prepared yet: the scholarship playbook isn't built, so I can't draft this one.");
    expect(s.href).toBeNull();
  });

  it('lists what can wait with the date it will be brought back', () => {
    const w = find('wait-01').ahead.canWait[0];
    expect(`${w.why} ${w.then}`).toBe('Due August 16. I will bring it back on July 28.');
  });

  it('describes a late reply, a clash and a changed page in one sentence each', () => {
    expect(find('overdue-01').ahead.tonight[0]).toMatchObject({ title: 'No answer yet from the registrar', why: 'They have had 25 working hours to answer, and I have already followed up once.' });
    expect(find('clash-01').ahead.tonight[0]).toMatchObject({ title: 'Two plans clash', why: 'Harbor Street Bank and Graduate office are both set for August 11 at 2 PM, their time.' });
    expect(find('clash-02').ahead.tonight[0].why).toBe('Harbor Street Bank is set for August 11 at 2 PM, their time, and your limits for Graduate office still allow the same slot.');
    const page = find('page-01').ahead.tonight[0];
    expect(page).toMatchObject({ title: 'This page changed: Registrar deadlines page', why: 'A page you follow was updated on July 15, so read it before you rely on it.', external: true, href: 'https://www.northfield.example/registrar/deadlines' });
  });

  it('"Small things" moves its own reminder, and "Suggest" only points it out', () => {
    const small = find('mode-01');
    expect(small.ahead.handled.map((h) => `${h.title}: ${h.note}`)).toEqual(['Visa documents reminder: Moved to Sunday to follow your deadline, which is now Monday, August 2.']);
    expect(small.ahead.canWait).toEqual([]);
    const suggest = find('mode-02');
    expect(suggest.ahead.handled).toEqual([]);
    expect(suggest.ahead.canWait.map((c) => `${c.title}: ${c.why} ${c.then}`)).toEqual(['Visa documents reminder: It is still set for Sunday, although your deadline is now Monday, August 2. Pick "Small things" below and I will keep reminders in step myself.']);
  });
});

describe('the two daily check-ins', () => {
  it('run from the queue twice a day, at the wake-up time and the check-in time, and not in between', async () => {
    const d = await openDb();
    try {
      const ctx = ctxAt(d, '2027-07-15T15:10:00Z'); // Thursday 8:40 PM in Mumbai
      await seedStudent(d, ctx.clock.now());
      await addConfirmedDeadline(d, { studentId: ASHA.id, title: 'Transcript', dueAt: new Date('2027-07-19T21:00:00Z'), sourceTz: ASHA.their_tz, sourceSentence: 'Due Monday.', needsAnswerFrom: 'registrar', playbookId: 'university-office', now: ctx.clock.now() });
      await runUntil(ctx, new Date('2027-07-17T15:40:00Z')); // two days later, 9:10 PM
      const rows = await d.query<{ at: Date; slot: string }>('SELECT at, slot FROM checkins WHERE student_id = $1 ORDER BY at', [ASHA.id]);
      expect(rows.map((r) => [new Date(r.at).toISOString(), r.slot])).toEqual([
        ['2027-07-15T15:30:00.000Z', 'evening'],
        ['2027-07-16T01:30:00.000Z', 'morning'],
        ['2027-07-16T15:30:00.000Z', 'evening'],
        ['2027-07-17T01:30:00.000Z', 'morning'],
        ['2027-07-17T15:30:00.000Z', 'evening'],
      ]);
      const jobs = await d.query<{ status: string }>("SELECT status FROM queue WHERE kind = 'checkin'");
      expect(jobs.map((j) => j.status)).toEqual(['done', 'done', 'done', 'done', 'done']);
      // Nothing was sent by any of them.
      expect(await d.query('SELECT 1 FROM outbox')).toEqual([]);
      expect(await d.query("SELECT 1 FROM messages WHERE direction = 'out'")).toEqual([]);
    } finally {
      await d.close();
    }
  });

  it('gives the same answer when the same check-in is run twice', async () => {
    const d = await openDb();
    try {
      const ctx = ctxAt(d, '2027-07-15T15:30:00Z');
      await seedStudent(d, ctx.clock.now());
      await addConfirmedDeadline(d, { studentId: ASHA.id, title: 'Transcript', dueAt: new Date('2027-07-16T21:00:00Z'), sourceTz: ASHA.their_tz, sourceSentence: 'Due Friday.', needsAnswerFrom: 'registrar', playbookId: 'university-office', now: ctx.clock.now() });
      let calls = 0;
      const counting: Ranker = { name: 'counting stand-in', isStandIn: true, rank: async (i) => ((calls += 1), { order: plainOrder(i.candidates), why: {} }) };
      const first = await runCheckIn(ctx, ASHA.id, 'evening', { ranker: counting });
      const second = await runCheckIn(ctx, ASHA.id, 'evening', { ranker: counting });
      expect(second).toEqual(first);
      expect(calls).toBe(1);
      expect((await d.query('SELECT 1 FROM checkins')).length).toBe(1);
    } finally {
      await d.close();
    }
  });

  it('makes no ranking call when there is nothing to rank', async () => {
    const d = await openDb();
    try {
      const ctx = ctxAt(d, '2027-07-15T15:30:00Z');
      await seedStudent(d, ctx.clock.now());
      let calls = 0;
      const record = await runCheckIn(ctx, ASHA.id, 'evening', { ranker: { name: 'counting', isStandIn: true, rank: async () => ((calls += 1), { order: [], why: {} }) } });
      expect(calls).toBe(0);
      expect(record.order).toEqual([]);
    } finally {
      await d.close();
    }
  });

  it('falls back to the plain rules when the ranker fails, and uses a reworded reason only if it is one sentence', async () => {
    const d = await openDb();
    try {
      const ctx = ctxAt(d, '2027-07-15T15:30:00Z');
      await seedStudent(d, ctx.clock.now());
      const id = await addConfirmedDeadline(d, { studentId: ASHA.id, title: 'Transcript', dueAt: new Date('2027-07-16T21:00:00Z'), sourceTz: ASHA.their_tz, sourceSentence: 'Due Friday.', needsAnswerFrom: 'registrar', playbookId: 'university-office', now: ctx.clock.now() });
      const failing: Ranker = { name: 'a failing ranker', isStandIn: false, rank: async () => Promise.reject(new Error('no answer')) };
      const record = await runCheckIn(ctx, ASHA.id, 'evening', { ranker: failing });
      expect(record.order).toEqual([`deadline:${id}`]);
      expect(record.rankedBy).toBe('a failing ranker could not answer, so the plain priority rules were used');
      const student = await getStudent(d, ASHA.id);
      expect((await lookAhead(d, student, ctx.clock.now())).tonight[0].why).toContain('It is due Friday 5 PM New York');

      // The next morning a ranker rewords the reason. One sentence is used. Two sentences are not.
      ctx.clock.set('2027-07-16T01:30:00Z');
      const wordy: Ranker = { name: 'a wordy ranker', isStandIn: false, rank: async (i) => ({ order: ['made-up-id', ...i.candidates.map((c) => c.id)], why: { [i.candidates[0].id]: 'The registrar closes at 5 PM their time today, so ask now.' } }) };
      const morning = await runCheckIn(ctx, ASHA.id, 'morning', { ranker: wordy });
      expect(morning.order).toEqual([`deadline:${id}`]);
      expect((await lookAhead(d, student, ctx.clock.now())).tonight[0].why).toBe('The registrar closes at 5 PM their time today, so ask now.');
    } finally {
      await d.close();
    }
  });

  it('does nothing at all while "stop everything" is on', async () => {
    const d = await openDb();
    try {
      const ctx = ctxAt(d, '2027-07-15T15:10:00Z');
      await seedStudent(d, ctx.clock.now());
      await stopEverything(ctx, ASHA.id);
      await runUntil(ctx, new Date('2027-07-16T02:00:00Z'));
      expect(await d.query('SELECT 1 FROM checkins')).toEqual([]);
      const jobs = await d.query<{ status: string }>("SELECT status FROM queue WHERE kind = 'checkin'");
      expect(jobs.map((j) => j.status)).toEqual(['cancelled', 'cancelled']);
    } finally {
      await d.close();
    }
  });
});

describe('turning suggestions down', () => {
  it('stops a kind after two dismissals, lists it, and brings it back when switched on again', async () => {
    const d = await openDb();
    try {
      const ctx = ctxAt(d, '2027-07-12T15:30:00Z'); // Monday evening
      await seedStudent(d, ctx.clock.now());
      await addConfirmedDeadline(d, { studentId: ASHA.id, title: 'Housing form', dueAt: new Date('2027-07-26T21:00:00Z'), sourceTz: ASHA.their_tz, sourceSentence: 'Due July 26.', needsAnswerFrom: 'housing office', playbookId: 'university-office', now: ctx.clock.now() });
      const student = await getStudent(d, ASHA.id);
      const tonight = async () => (await lookAhead(d, student, ctx.clock.now())).tonight;

      // First "Not now": gone for tonight, back tomorrow.
      await dismissSuggestion(d, student, (await tonight())[0], ctx.clock.now(), 'dismissed');
      expect(await tonight()).toEqual([]);
      expect((await lookAhead(d, student, ctx.clock.now())).stopped).toEqual([]);
      ctx.clock.advanceMinutes(24 * 60);
      expect((await tonight()).map((s) => s.title)).toEqual(['Ask the housing office about your housing form']);

      // Second "Not now": that kind is stopped. Turning it back on the same evening shows it again at once.
      await dismissSuggestion(d, student, (await tonight())[0], ctx.clock.now(), 'dismissed');
      expect((await lookAhead(d, student, ctx.clock.now())).stopped.map((s) => s.kind)).toEqual(['deadline:university-office']);
      await turnBackOn(d, student, 'deadline:university-office');
      expect((await tonight()).map((s) => s.title)).toEqual(['Ask the housing office about your housing form']);

      // Turned down twice more: stopped again, and it stays stopped on later days.
      await dismissSuggestion(d, student, (await tonight())[0], ctx.clock.now(), 'dismissed');
      ctx.clock.advanceMinutes(24 * 60);
      await dismissSuggestion(d, student, (await tonight())[0], ctx.clock.now(), 'dismissed');
      ctx.clock.advanceMinutes(48 * 60);
      expect(await tonight()).toEqual([]);
      const ahead = await lookAhead(d, student, ctx.clock.now());
      expect(ahead.stopped).toEqual([{ kind: 'deadline:university-office', label: 'Deadlines that need an answer first (University)' }]);

      // Turned back on: the suggestion returns, and the count starts again.
      await turnBackOn(d, student, 'deadline:university-office');
      expect((await tonight()).map((s) => s.title)).toEqual(['Ask the housing office about your housing form']);
      expect((await lookAhead(d, student, ctx.clock.now())).stopped).toEqual([]);
      const row = await d.one<{ times: number; muted: boolean }>('SELECT times, muted FROM dismissed_kinds WHERE student_id = $1', [ASHA.id]);
      expect(row).toEqual({ times: 0, muted: false });
    } finally {
      await d.close();
    }
  });

  it('"Not tonight" puts it off without counting against the kind', async () => {
    const d = await openDb();
    try {
      const ctx = ctxAt(d, '2027-07-12T15:30:00Z');
      await seedStudent(d, ctx.clock.now());
      await addConfirmedDeadline(d, { studentId: ASHA.id, title: 'Housing form', dueAt: new Date('2027-07-26T21:00:00Z'), sourceTz: ASHA.their_tz, sourceSentence: 'Due July 26.', needsAnswerFrom: 'housing office', playbookId: 'university-office', now: ctx.clock.now() });
      const student = await getStudent(d, ASHA.id);
      for (let night = 0; night < 3; night++) {
        const ahead = await lookAhead(d, student, ctx.clock.now());
        expect(ahead.tonight).toHaveLength(1);
        await dismissSuggestion(d, student, ahead.tonight[0], ctx.clock.now(), 'snoozed');
        expect((await lookAhead(d, student, ctx.clock.now())).tonight).toEqual([]);
        ctx.clock.advanceMinutes(24 * 60);
      }
      expect(await d.query('SELECT 1 FROM dismissed_kinds')).toEqual([]);
    } finally {
      await d.close();
    }
  });
});

describe('followed pages', () => {
  it('reads a page once a day at most, takes the first read as the starting point, and flags one change once', async () => {
    const d = await openDb();
    try {
      const ctx = ctxAt(d, '2027-07-12T15:30:00Z');
      await seedStudent(d, ctx.clock.now());
      const student = await getStudent(d, ASHA.id);
      const url = 'https://www.northfield.example/registrar/deadlines';
      const id = await followPage(d, { studentId: ASHA.id, title: 'Registrar deadlines page', url, playbookId: 'university-office', now: ctx.clock.now() });
      const pages = new SamplePages({ [url]: 'version-1' });

      // First read: a starting point, no notice.
      expect(await checkPages(d, pages, student, ctx.clock.now())).toEqual({ checked: 1, changed: [], failed: [] });
      // Later the same day it is not read again, even though it changed.
      pages.set(url, 'version-2');
      ctx.clock.advanceMinutes(10 * 60);
      expect(await checkPages(d, pages, student, ctx.clock.now())).toEqual({ checked: 0, changed: [], failed: [] });
      // The next day the change is seen, once.
      ctx.clock.advanceMinutes(14 * 60);
      expect(await checkPages(d, pages, student, ctx.clock.now())).toEqual({ checked: 1, changed: [id], failed: [] });
      expect((await findCandidates(d, student, ctx.clock.now())).map((c) => c.id)).toEqual([`page:${id}`]);
      // The day after: it fails to load. No new notice, and the old fingerprint is kept.
      pages.set(url, null);
      ctx.clock.advanceMinutes(24 * 60);
      expect(await checkPages(d, pages, student, ctx.clock.now())).toEqual({ checked: 1, changed: [], failed: [id] });
      // Unchanged the day after that: nothing new.
      pages.set(url, 'version-2');
      ctx.clock.advanceMinutes(24 * 60);
      expect(await checkPages(d, pages, student, ctx.clock.now())).toEqual({ checked: 1, changed: [], failed: [] });
      // Turning the notice down counts as having read it.
      const ahead = await lookAhead(d, student, ctx.clock.now());
      await dismissSuggestion(d, student, ahead.tonight[0], ctx.clock.now(), 'snoozed');
      ctx.clock.advanceMinutes(48 * 60);
      expect(await findCandidates(d, student, ctx.clock.now())).toEqual([]);
    } finally {
      await d.close();
    }
  });

  it("tonight's version reads nothing from the internet", async () => {
    expect(await new NoLivePages().check()).toEqual({ ok: false, reason: 'No live pages are read tonight.' });
  });
});

describe('the ranker', () => {
  const c = (id: string, type: RankCandidate['type'], hoursLeft: number | null, lastChance = false): RankCandidate => ({ id, type, title: id, why: 'Because.', hoursLeft, lastChance });

  it('follows the plain priority rules', () => {
    expect(plainOrder([c('page', 'page_changed', null), c('late', 'overdue_reply', null), c('far', 'deadline', 400), c('need', 'dependency', null), c('clash', 'clash', 600)])).toEqual(['clash', 'need', 'far', 'late', 'page']);
    expect(plainOrder([c('need', 'dependency', null), c('soon', 'deadline', 30), c('sooner', 'deadline', 10)])).toEqual(['sooner', 'soon', 'need']);
    expect(plainOrder([c('soon', 'deadline', 10), c('last', 'deadline', 60, true)])).toEqual(['last', 'soon']);
  });

  it('cleans up whatever a ranker returns', () => {
    const cs = [c('a', 'deadline', 30), c('b', 'dependency', null)];
    expect(cleanRanking({ order: ['zzz', 'b', 'b'], why: { b: 'One sentence.', a: 'Two sentences. Not allowed.', zzz: 'Unknown.' } }, cs)).toEqual({ order: ['b', 'a'], why: { b: 'One sentence.' } });
    expect(cleanRanking({ order: undefined as unknown as string[], why: undefined as unknown as Record<string, string> }, cs)).toEqual({ order: ['a', 'b'], why: {} });
  });

  it('knows one sentence from two', () => {
    expect(isOneSentence('It is due Friday 5 PM New York = Saturday 2:30 AM for you, and it needs an answer from them first.')).toBe(true);
    expect(isOneSentence('Due August 20. I will bring it back on August 1.')).toBe(false);
    expect(isOneSentence('No full stop')).toBe(false);
    expect(isOneSentence('')).toBe(false);
  });
});

describe('cost per student per day', () => {
  it('is zero tonight, and adds up real calls when there are some', async () => {
    const d = await openDb();
    try {
      const ctx = ctxAt(d, '2027-07-15T15:30:00Z');
      await seedStudent(d, ctx.clock.now());
      const student = await getStudent(d, ASHA.id);
      const none = await costToday(d, student, ctx.clock.now());
      expect(none).toMatchObject({ calls: 0, costUsd: 0, perStudentUsd: 0, students: 1 });
      expect(costLine(none, true)).toBe('$0.00 today: no model was called. The stand-in ranks suggestions.');

      // Two calls today and one yesterday (before midnight in Mumbai).
      const add = (at: string, purpose: string, cost: number) => d.query('INSERT INTO model_usage (at, model, purpose, input_tokens, output_tokens, cost_usd) VALUES ($1, $2, $3, $4, $5, $6)', [at, 'claude-opus-5-6', purpose, 1000, 200, cost]);
      await add('2027-07-15T10:00:00Z', 'rank', 0.008);
      await add('2027-07-15T15:00:00Z', 'decide', 0.03);
      await add('2027-07-14T10:00:00Z', 'rank', 0.5);
      const some = await costToday(d, student, ctx.clock.now());
      expect(some.calls).toBe(2);
      expect(some.costUsd).toBeCloseTo(0.038, 6);
      expect(some.byPurpose.map((p) => [p.purpose, p.calls])).toEqual([
        ['decide', 1],
        ['rank', 1],
      ]);
      expect(costLine(some, false)).toBe('$0.04 per student today: 2 model calls, 2,000 tokens in and 400 out, $0.04 in all.');
    } finally {
      await d.close();
    }
  });
});
