// Demo night: plays one scenario through the real agent loop and writes down what happened.
//
// Each run gets its own in-memory database and its own test clock, starting at
// 9:30 PM in Mumbai on Thursday 15 July 2027. The job is made with the same
// functions the app's screens use (createJob, approveBrief, createRoommateJob),
// the simulated people answer through the same queue, and the night is run with
// runUntil, one minute at a time, until 7:00 AM.
//
// Everything in the recording is then read from that run: messages, the decision
// log, plan versions and the approved limits. Nothing is typed in here.
//
// The model is always the scripted stand-in. The demo never calls a real model,
// so a visitor can never cost money.
import { TestClock } from '@/core/clock';
import { zonedParts, zonedToUtc } from '@/core/time';
import type { Plan } from '@/core/types';
import { ScriptedModel } from '@/adapters/model/scripted';
import { LocalNotifier, LocalOutbox, SampleLookup } from '@/adapters/outside';
import { openDb, type Db } from '../db/client';
import { addConfirmedDeadline } from '../deadlines';
import { approveBrief, createJob } from '../engine/handoff';
import { enqueue, failedJobs, runUntil } from '../engine/queue';
import { registerSimPerson } from '../engine/sim';
import { addLog, getFacts, getJob, getStudent, listItems, listLog, planHistory, type Ctx, type JobRow, type LogRow, type MessageRow, type StudentRow } from '../engine/store';
import { createRoommateJob, linkForJob, listVisitors, type PrefChoice } from '../links/engine';
import type { LinkEvent } from '../links/events';
import { ROOMMATE_GOAL, SIM_VISITORS } from '../links/seed';
import { ASHA, ASHA_ID, BANK_GOAL, REGISTRAR_GOAL, seedStudent, SIM_BANK, SIM_REGISTRAR } from '../sim/asha';
import { DEMO_MINUTES, DEMO_START, parseLimits, type DemoEvent, type PlanLine, type Recording, type ScenarioId } from './scenarios';

const START_MS = Date.parse(DEMO_START);

function at(minute: number): Date {
  return new Date(START_MS + minute * 60_000);
}

function minuteOf(date: Date | string): number {
  return Math.round((new Date(date).getTime() - START_MS) / 60_000);
}

function cap(text: string): string {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

function lowerFirst(text: string): string {
  return /^[A-Z][a-z]/.test(text) ? text[0].toLowerCase() + text.slice(1) : text;
}

function numberWord(n: number): string {
  return ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][n] ?? String(n);
}

/**
 * The student's own labels, said about her: "My name", "Program", "Student ID number" becomes
 * "Name, program, student ID number", and "My place is at risk" becomes "Her place is at risk".
 */
function listOf(labels: string[], possessive?: string): string {
  if (labels.length === 0) return 'Nothing';
  return cap(labels.map((l) => lowerFirst(possessive ? l.replace(/^My /, `${cap(possessive)} `) : l.replace(/^My /, ''))).join(', '));
}

const BRANCH_NAME: Record<string, string> = { yes: 'Yes', no: 'No', silence: 'Silence', surprise: 'Surprise' };

/** What the run left behind, for tests: the raw words every line of the recording must come from. */
export type Trace = {
  messages: { minute: number; direction: 'in' | 'out'; author: string; kind: string; body: string; answers: string | null; id: string; handledAs: string | null }[];
  log: { minute: number; step: string; title: string; note: string }[];
  job: { status: string; summary: string; settled: { title: string; detail: string } | null; flags: string[] };
  /** Things waiting for the student in the morning. */
  openItems: string[];
  flagItems: string[];
  planVersions: number;
  /** Roommates only. */
  visitors: { firstName: string; status: string; headline: string | null; misses: string[]; offeredCall: boolean; hasContact: boolean }[];
};

export type Run = { recording: Recording; trace: Trace };

type World = { db: Db; clock: TestClock; ctx: Ctx; student: StudentRow };

async function makeWorld(): Promise<World> {
  const db = await openDb();
  const clock = new TestClock(DEMO_START);
  const model = new ScriptedModel();
  const ctx: Ctx = { db, clock, model, email: new LocalOutbox(), lookup: new SampleLookup(), notifier: new LocalNotifier(), pace: { replyMinutes: 2, holdMinutes: 1 } };
  await seedStudent(db, clock.now());
  return { db, clock, ctx, student: await getStudent(db, ASHA_ID) };
}

type Watch = { goalMetAt: number | null; needsYouAt: number | null; backupAt: number | null };

/** Runs the night one minute at a time, noting the minute at which the job's state changed. */
async function playNight(w: World, jobId: string, from: number): Promise<Watch> {
  const seen: Watch = { goalMetAt: null, needsYouAt: null, backupAt: null };
  for (let m = from; m <= DEMO_MINUTES; m++) {
    await runUntil(w.ctx, at(m));
    const job = await getJob(w.db, jobId);
    if (seen.goalMetAt === null && job.detail.settled) seen.goalMetAt = m;
    if (seen.needsYouAt === null && job.status === 'needs_you') seen.needsYouAt = m;
    if (seen.backupAt === null && job.detail.memo?.offeredBackup) seen.backupAt = m;
  }
  const failed = await failedJobs(w.db);
  if (failed.length > 0) throw new Error(`The demo night did not run cleanly: ${failed[0].kind}: ${failed[0].last_error ?? 'unknown error'}`);
  return seen;
}

type JobMessage = MessageRow & { counterpart_name: string };

async function jobMessages(db: Db, jobId: string): Promise<JobMessage[]> {
  return db.query<JobMessage>('SELECT m.*, c.counterpart_name FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.job_id = $1 ORDER BY m.at, m.direction, m.id', [jobId]);
}

type Placed = { ms: number; rank: number; n: number; event: DemoEvent };

class Feed {
  private readonly list: Placed[] = [];
  add(when: Date | string, rank: number, event: Omit<DemoEvent, 'atMinute'>): void {
    const ms = new Date(when).getTime();
    this.list.push({ ms, rank, n: this.list.length, event: { ...event, atMinute: minuteOf(new Date(ms)) } });
  }
  sorted(): DemoEvent[] {
    return [...this.list].sort((a, b) => a.ms - b.ms || a.rank - b.rank || a.n - b.n).map((p) => p.event);
  }
}

/** What the agent did about each incoming message, word for word from its decision log. */
function addMessageEvents(feed: Feed, messages: JobMessage[], log: LogRow[], names: { student: string; assistant: string }): void {
  for (const m of messages) {
    if (m.direction === 'out' && m.kind === 'first') feed.add(m.at, 0, { who: names.student, text: m.body, said: null, tone: 'me' });
    if (m.direction === 'out' && m.kind === 'follow_up') {
      const row = log.find((l) => l.about_message_id === m.id && l.step === 'follow_up');
      if (row) feed.add(m.at, 2, { who: names.assistant, text: row.note, said: m.body, tone: 'ai' });
    }
    if (m.direction !== 'in') continue;

    feed.add(m.at, 1, { who: m.author === 'counterpart' ? m.counterpart_name : 'Unknown sender', text: m.body, said: null, tone: 'them' });
    const rows = log.filter((l) => l.about_message_id === m.id);
    const answers = messages.filter((x) => x.direction === 'out' && x.in_reply_to === m.id);
    const reply = answers.find((x) => x.kind === 'reply');
    const holding = answers.find((x) => x.kind === 'holding');
    const limits = rows.find((l) => l.step === 'check_limits');
    const stopped = rows.find((l) => l.step === 'hold' || l.step === 'ask_student' || l.step === 'wake');
    const blocked = rows.find((l) => l.step === 'flag' && (l.data as { link?: { kind?: string } }).link?.kind === 'blocked');
    const flagged = blocked ?? rows.find((l) => l.step === 'flag');
    const quiet = rows.find((l) => l.step === 'stop');

    if (flagged) feed.add(flagged.at, 2, { who: names.assistant, text: flagged.note, said: null, tone: 'stop' });
    else if (stopped) feed.add(holding ? holding.at : stopped.at, 2, { who: names.assistant, text: `${stopped.title} ${stopped.note}`, said: holding ? holding.body : null, tone: 'stop' });
    else if (reply && limits) feed.add(reply.at, 2, { who: names.assistant, text: limits.note, said: reply.body, tone: 'ai' });
    else if (quiet) feed.add(quiet.at, 2, { who: names.assistant, text: quiet.note, said: null, tone: 'ai' });

    // Things it noted along the way, such as "they said you need a US phone number".
    for (const p of rows.filter((l) => l.step === 'plan')) feed.add(p.at, 3, { who: names.assistant, text: p.note, said: null, tone: 'ai' });
  }
}

function branchLines(plan: Plan, stepId: string, minuteFor: (on: string) => number | null, dropped: Map<string, number>): PlanLine[] {
  const step = plan.steps.find((s) => s.id === stepId);
  if (!step) return [];
  return step.branches.map((b) => ({
    label: `${BRANCH_NAME[b.on] ?? b.on}: ${b.then}`,
    atMinute: minuteFor(b.on),
    droppedAtMinute: dropped.get(`${stepId}:${b.on}`) ?? null,
    branch: true,
  }));
}

/** The minute at which each branch was first marked as dropped, read from the saved plan versions. */
function droppedBranches(versions: (Plan & { createdAt: Date })[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const v of versions) {
    for (const s of v.steps) {
      for (const b of s.branches) {
        const key = `${s.id}:${b.on}`;
        if (b.dropped && !out.has(key)) out.set(key, minuteOf(v.createdAt));
      }
    }
  }
  return out;
}

async function buildTrace(w: World, jobId: string, messages: JobMessage[], log: LogRow[], versions: number): Promise<Trace> {
  const job = await getJob(w.db, jobId);
  const items = (await listItems(w.db, ASHA_ID)).filter((i) => i.job_id === jobId);
  const link = await linkForJob(w.db, jobId);
  const visitors = link ? await listVisitors(w.db, link.id) : [];
  return {
    messages: messages.map((m) => ({ minute: minuteOf(m.at), direction: m.direction, author: m.author, kind: m.kind, body: m.body, answers: m.in_reply_to, id: m.id, handledAs: m.handled_as })),
    log: log.map((l) => ({ minute: minuteOf(l.at), step: l.step, title: l.title, note: l.note })),
    job: { status: job.status, summary: job.summary, settled: job.detail.settled ?? null, flags: job.detail.flags ?? [] },
    openItems: items.filter((i) => i.status === 'open' && ['decision', 'question', 'wake'].includes(i.kind)).map((i) => i.title),
    flagItems: items.filter((i) => i.kind === 'flag').map((i) => i.title),
    planVersions: versions,
    visitors: visitors.map((v) => ({
      firstName: v.first_name,
      status: v.status,
      headline: v.result?.headline ?? null,
      misses: (v.result?.misses ?? []).map((x) => x.text),
      offeredCall: v.student_says_yes || v.offered_times !== null || v.offered_at !== null,
      hasContact: v.contact !== null,
    })),
  };
}

/** The morning line: the settled result, anything flagged, and what is waiting for her. All read from the job. */
function morningText(job: JobRow, open: string[]): string {
  const parts: string[] = [];
  const s = job.detail.settled;
  if (s) parts.push(`${s.title}.`, /[.!?]$/.test(s.detail) ? s.detail : `${s.detail}.`);
  else if (job.summary) parts.push(job.summary);
  for (const f of job.detail.flags ?? []) parts.push(f);
  parts.push(open.length === 0 ? 'Nothing needs you.' : `${cap(numberWord(open.length))} decision${open.length === 1 ? ' needs' : 's need'} you: ${open[0]}`);
  return parts.join(' ');
}

// ---------- Scenarios 1 and 2: an office, by email ----------

type EmailSetup = {
  playbookId: string;
  goal: string;
  answers: Record<string, 'yes' | 'no'>;
  /** The minute she hands it off, and the minute she approves the limits and the first email goes. */
  handoffAt: number;
  approveAt: number;
  choose: (job: JobRow) => { share: string[]; agree: string[]; wake: string[]; firstMessage?: string };
};

async function playEmail(w: World, scenario: ScenarioId, on: string[], setup: EmailSetup): Promise<Run> {
  const { db, ctx, clock, student } = w;
  clock.set(at(setup.handoffAt));
  const jobId = await createJob(ctx, { studentId: ASHA_ID, playbookId: setup.playbookId, goal: setup.goal, answers: setup.answers });
  clock.set(at(setup.approveAt));
  await approveBrief(ctx, jobId, setup.choose(await getJob(db, jobId)));
  const seen = await playNight(w, jobId, setup.approveAt);

  const job = await getJob(db, jobId);
  const messages = await jobMessages(db, jobId);
  const log = await listLog(db, jobId);
  const versions = await planHistory(db, jobId);
  const plan = versions[versions.length - 1];
  const facts = await getFacts(db, ASHA_ID);
  const brief = job.brief ?? { mayShare: [], mayAgree: [], mustAsk: [], wakeIf: [] };
  const names = { student: student.first_name, assistant: `${student.first_name}'s assistant` };

  const feed = new Feed();
  addMessageEvents(feed, messages, log, names);
  // Things it did that are not about one message, such as moving the deadline once the answer was yes.
  const approvedAt = job.approved_at ? new Date(job.approved_at).getTime() : 0;
  for (const l of log.filter((x) => x.step === 'plan' && !x.about_message_id && new Date(x.at).getTime() > approvedAt)) feed.add(l.at, 3, { who: names.assistant, text: l.note, said: null, tone: 'ai' });
  const trace = await buildTrace(w, jobId, messages, log, versions.length);
  const report = log.find((l) => l.step === 'report');
  if (report) feed.add(report.at, 9, { who: 'Morning report', text: morningText(job, trace.openItems), said: null, tone: 'done' });

  // The plan, with the minute each step and branch was reached.
  const firstSent = messages.find((m) => m.direction === 'out' && m.kind === 'first');
  const firstRead = log.find((l) => l.step === 'read');
  const followUp = messages.find((m) => m.direction === 'out' && m.kind === 'follow_up');
  const dropped = droppedBranches(versions);
  const lines: PlanLine[] = [];
  plan.steps.forEach((s, i) => {
    const last = i === plan.steps.length - 1;
    const reached = i === 0 ? (firstSent ? minuteOf(firstSent.at) : null) : last ? (report ? minuteOf(report.at) : null) : firstRead ? minuteOf(firstRead.at) : null;
    lines.push({ label: s.title, atMinute: reached, droppedAtMinute: null, branch: false });
    lines.push(
      ...branchLines(
        plan,
        s.id,
        (branch) => (branch === 'yes' ? seen.goalMetAt : branch === 'no' ? seen.backupAt : branch === 'silence' ? (followUp ? minuteOf(followUp.at) : null) : seen.needsYouAt),
        dropped,
      ),
    );
  });

  const label = (key: string) => facts.find((f) => f.key === key)?.label ?? key;
  const limits = [
    { k: 'May share', v: listOf(brief.mayShare.map(label)) },
    { k: 'May agree to', v: brief.mayAgree.length === 0 ? 'Nothing' : brief.mayAgree.map((o, i) => (i === 0 ? o.label : lowerFirst(o.label))).join(', or ') },
    ...(brief.wakeIf.length > 0 ? [{ k: 'Wake her if', v: listOf(brief.wakeIf.map((t) => t.label), student.possessive_pronoun) }] : []),
    { k: 'Always locked', v: 'Passport scans, government ID numbers, bank details, payments' },
  ];

  return { recording: { scenario, limitsOn: on, limits, plan: lines, events: feed.sorted(), standIn: true, model: ctx.model.name }, trace };
}

async function playUniversity(w: World, on: string[]): Promise<Run> {
  const has = (id: string) => on.includes(id);
  await registerSimPerson(w.db, SIM_REGISTRAR);
  // The deadline she confirmed before bed, from the email she pasted. A "yes" really moves it.
  await addConfirmedDeadline(w.db, {
    studentId: ASHA_ID,
    title: 'Transcript',
    dueAt: zonedToUtc({ year: 2027, month: 7, day: 16, hour: 17, minute: 0 }, ASHA.their_tz).date,
    sourceTz: ASHA.their_tz,
    sourceSentence: 'Please submit your final transcript by Friday, July 16 at 5 PM.',
    needsAnswerFrom: 'registrar',
    playbookId: 'university-office',
    now: w.clock.now(),
  });
  return playEmail(w, 'university', on, {
    playbookId: 'university-office',
    goal: REGISTRAR_GOAL,
    answers: { backup: has('backup') ? 'yes' : 'no' },
    handoffAt: 0,
    approveAt: 1,
    choose: (job) => {
      const p = job.detail.proposed!;
      return {
        share: p.share.filter((c) => (c.id === 'student_id' ? has('student_id') : c.on)).map((c) => c.id),
        agree: p.agree.filter((c) => (c.id === 'day' ? has('agree_day') : true)).map((c) => c.id),
        wake: p.wake.map((c) => c.id),
      };
    },
  });
}

async function playBank(w: World, on: string[]): Promise<Run> {
  const visit = on.includes('visit');
  const [answer, booked, stranger] = SIM_BANK.lines;
  // The same invented branch and the same words as the app's example night. If the agent may not
  // agree to a visit, the branch has nothing to confirm, so that line is left out.
  await registerSimPerson(w.db, {
    ...SIM_BANK,
    lines: [{ ...answer, delayMinutes: 168 }, ...(visit ? [{ ...booked, delayMinutes: 12 }] : []), { ...stranger, delayMinutes: visit ? 48 : 60 }],
  });
  return playEmail(w, 'bank', on, {
    playbookId: 'bank',
    goal: BANK_GOAL,
    answers: {},
    handoffAt: 1,
    approveAt: 2,
    choose: (job) => {
      const p = job.detail.proposed!;
      // With the visit switched off she also takes the offer of dates out of her first email.
      let firstMessage = job.first_message ?? '';
      if (!visit) for (const c of p.agree) firstMessage = firstMessage.replace(` ${c.label} works for me.`, '');
      return { share: p.share.filter((c) => c.on).map((c) => c.id), agree: visit ? p.agree.map((c) => c.id) : [], wake: p.wake.map((c) => c.id), firstMessage };
    },
  });
}

// ---------- Scenario 3: roommates, on a shared link ----------

/** The next time the student's clock reads "HH:MM", at or after now. */
function nightTime(now: Date, tz: string, hhmm: string): Date {
  const [h, m] = hhmm.split(':').map(Number);
  const p = zonedParts(now, tz);
  for (let i = 0; i < 3; i++) {
    const d = new Date(Date.UTC(p.year, p.month - 1, p.day + i));
    const when = zonedToUtc({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: h, minute: m }, tz).date;
    if (when >= now) return when;
  }
  return new Date(now.getTime() + 86_400_000);
}

/** The must-haves a visitor of the demo can change, as choices the roommate screen itself offers. */
export function roommateChoices(on: string[]): PrefChoice[] {
  const choices: PrefChoice[] = [];
  if (on.includes('budget_1800')) choices.push({ questionId: 'budget', prefId: 'max-1800', weight: 'must' });
  if (!on.includes('smoking_must')) choices.push({ questionId: 'smoking', prefId: 'none', weight: 'dont_mind' });
  if (!on.includes('quiet_must')) choices.push({ questionId: 'quiet', prefId: 'after-11', weight: 'dont_mind' });
  return choices;
}

async function playRoommates(w: World, on: string[]): Promise<Run> {
  const { db, ctx, clock, student } = w;
  clock.set(at(1));
  const { jobId, token } = await createRoommateJob(ctx, { studentId: ASHA_ID, goal: ROOMMATE_GOAL, choices: roommateChoices(on) });

  // 9:35 PM: she posts the link herself. The six invented people from the app's example night
  // then tap it at the same times and give the same answers, through the same queue.
  clock.set(at(5));
  const now = clock.now();
  await addLog(db, { jobId, at: now, step: 'student', title: 'Posted the link', note: 'One link, in the admitted-students group.', data: { link: { kind: 'posted' } } });
  let n = 0;
  const add = async (when: Date, payload: LinkEvent) => {
    n += 1;
    await enqueue(db, { kind: 'link_event', runAt: when, payload, key: `demo-visitor:${jobId}:${n}`, now });
  };
  for (const v of SIM_VISITORS) {
    const start = nightTime(now, student.home_tz, v.starts);
    await add(start, { type: 'visit', token, sim: v.sim, firstName: v.firstName, room: v.room, tz: v.tz });
    for (const [i, [questionId, optionId]] of v.answers.entries()) {
      const minutes = (i + 1) * (v.every ?? 1) + (i === v.answers.length - 1 && v.answers.length > 3 ? 1 : 0);
      await add(new Date(start.getTime() + minutes * 60_000), { type: 'answer', token, sim: v.sim, questionId, optionId });
    }
    if (v.asks) await add(nightTime(now, student.home_tz, v.asks.at), { type: 'ask', token, sim: v.sim, text: v.asks.text });
  }
  await playNight(w, jobId, 5);

  const job = await getJob(db, jobId);
  const messages = await jobMessages(db, jobId);
  const log = await listLog(db, jobId);
  const versions = await planHistory(db, jobId);
  const plan = versions[versions.length - 1];
  const link = (await linkForJob(db, jobId))!;
  const facts = await getFacts(db, ASHA_ID);
  const names = { student: student.first_name, assistant: `${student.first_name}'s assistant` };
  type LinkData = { link?: { kind?: string; misses?: string[]; halfway?: number } };
  const kind = (l: LogRow) => (l.data as LinkData).link?.kind;
  const first = (k: string, also: (l: LogRow) => boolean = () => true) => {
    const row = log.find((l) => kind(l) === k && also(l));
    return row ? minuteOf(row.at) : null;
  };

  const feed = new Feed();
  for (const l of log) {
    if (kind(l) === 'created') feed.add(l.at, 2, { who: names.assistant, text: `${l.title}. ${l.note}`, said: null, tone: 'ai' });
    if (kind(l) === 'posted') feed.add(l.at, 0, { who: names.student, text: l.note, said: null, tone: 'me' });
    if (kind(l) === 'finished') feed.add(l.at, 2, { who: names.assistant, text: l.note, said: null, tone: 'ai' });
    if (kind(l) === 'summary') feed.add(l.at, 9, { who: 'Morning report', text: l.note, said: null, tone: 'done' });
  }
  addMessageEvents(feed, messages, log, names);

  const summaryRow = log.find((l) => kind(l) === 'summary');
  const leftHalfway = summaryRow && ((summaryRow.data as LinkData).link?.halfway ?? 0) > 0 ? minuteOf(summaryRow.at) : null;
  const dropped = droppedBranches(versions);
  const lines: PlanLine[] = [];
  plan.steps.forEach((s, i) => {
    const last = i === plan.steps.length - 1;
    const reached = i === 0 ? first('created') : last ? first('summary') : s.branches.length > 0 ? first('started') : first('posted');
    lines.push({ label: s.title, atMinute: reached, droppedAtMinute: null, branch: false });
    lines.push(
      ...branchLines(
        plan,
        s.id,
        (branch) =>
          branch === 'yes'
            ? first('finished', (l) => ((l.data as LinkData).link?.misses ?? []).length === 0)
            : branch === 'no'
              ? first('finished', (l) => ((l.data as LinkData).link?.misses ?? []).length > 0)
              : branch === 'silence'
                ? leftHalfway
                : first('blocked'),
        dropped,
      ),
    );
  });

  const label = (key: string) => facts.find((f) => f.key === key)?.label ?? key;
  const musts = link.preferences.filter((p) => p.weight === 'must' && p.label).map((p) => p.label);
  const nice = link.preferences.filter((p) => p.weight === 'nice' && p.label).map((p) => p.label);
  const limits = [
    { k: 'Must have', v: musts.length === 0 ? 'Nothing' : cap(musts.join(', ')) },
    ...(nice.length > 0 ? [{ k: 'Nice to have', v: cap(nice.join(', ')) }] : []),
    { k: 'May share', v: listOf((job.brief?.mayShare ?? []).map(label)) },
    { k: 'Always locked', v: 'Phone number, address, travel dates, payments' },
  ];

  const trace = await buildTrace(w, jobId, messages, log, versions.length);
  return { recording: { scenario: 'roommates', limitsOn: on, limits, plan: lines, events: feed.sorted(), standIn: true, model: ctx.model.name }, trace };
}

/** Plays one scenario with the given limits and returns the recording with the raw material it came from. */
export async function runScenario(scenario: ScenarioId, limitsOn?: string[]): Promise<Run> {
  const on = parseLimits(scenario, limitsOn);
  const w = await makeWorld();
  try {
    if (scenario === 'university') return await playUniversity(w, on);
    if (scenario === 'bank') return await playBank(w, on);
    return await playRoommates(w, on);
  } finally {
    await w.db.close();
  }
}
