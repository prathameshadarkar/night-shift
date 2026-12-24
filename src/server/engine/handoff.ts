// From a handoff to an approved night brief, and the controls the student keeps:
// stop everything, stop one job, take over, answer in their own words.
import { validateBrief } from '@/core/policy/checker';
import { formatTimeShort, isOpen, minutesUntilClose, nextOpen, zonedParts, zonedToUtc, type OfficeHours } from '@/core/time';
import { fill } from '@/core/playbooks/schema';
import { PlanSchema, type NightBrief, type Plan, type PlanStep } from '@/core/types';
import type { PrepareOutput, SharedFact } from '@/adapters/model/types';
import { json, ts } from '../db/client';
import { getPlaybook } from '../playbooks';
import { enqueue } from './queue';
import { sendMessage, type SendResult } from './send';
import { registerSimPerson, scheduleSimAfterStudent } from './sim';
import {
  addLog,
  conversationForJob,
  getFacts,
  getJob,
  getStudent,
  isStopAll,
  latestPlan,
  newId,
  newToken,
  nextWake,
  nightStart,
  savePlanVersion,
  summarize,
  updateJob,
  type Chip,
  type Ctx,
  type JobDetail,
  type StudentRow,
} from './store';

export class HandoffError extends Error {}

function wakeLabel(student: StudentRow): string {
  const [h, m] = student.wake_time.split(':').map(Number);
  return m === 0 ? `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}` : `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/** One follow-up, an hour before they close on the day the first message goes out (or the next working day). */
function followUpTime(startAt: Date, hours: OfficeHours): Date {
  const p = zonedParts(startAt, hours.tz);
  const [ch, cm] = hours.close.split(':').map(Number);
  const close = zonedToUtc({ year: p.year, month: p.month, day: p.day, hour: ch, minute: cm }, hours.tz).date;
  const candidate = new Date(close.getTime() - 60 * 60_000);
  if (candidate.getTime() - startAt.getTime() >= 60 * 60_000) return candidate;
  const nextDay = nextOpen(new Date(close.getTime() + 60_000), hours);
  const q = zonedParts(nextDay, hours.tz);
  const nextClose = zonedToUtc({ year: q.year, month: q.month, day: q.day, hour: ch, minute: cm }, hours.tz).date;
  return new Date(nextClose.getTime() - 60 * 60_000);
}

/** Guesses the playbook from the words of a handoff. The student can always pick another tile. */
export function guessPlaybook(goal: string, playbooks: { id: string; matchWords: string[] }[]): string | null {
  const lower = goal.toLowerCase();
  let best: { id: string; score: number } | null = null;
  for (const p of playbooks) {
    const score = p.matchWords.filter((w) => lower.includes(w.toLowerCase())).length;
    if (score > 0 && (!best || score > best.score)) best = { id: p.id, score };
  }
  return best?.id ?? null;
}

export async function prepareHandoff(ctx: Ctx, input: { studentId: string; goal: string; playbookId: string }): Promise<PrepareOutput> {
  const student = await getStudent(ctx.db, input.studentId);
  return ctx.model.prepare({ goal: input.goal, playbook: getPlaybook(input.playbookId), now: ctx.clock.now(), theirTz: student.their_tz });
}

/** Takes a handoff, looks up who to write to, and makes the first plan. Nothing is sent. */
export async function createJob(ctx: Ctx, input: { studentId: string; playbookId: string; goal: string; answers?: Record<string, 'yes' | 'no'>; deadlineId?: string }): Promise<string> {
  const goal = input.goal.trim();
  if (!goal) throw new HandoffError('Say or type what you want handled first.');
  if (goal.length > 2000) throw new HandoffError('That is too long. Keep it to a few sentences.');
  const { db } = ctx;
  const now = ctx.clock.now();
  const student = await getStudent(db, input.studentId);
  const playbook = getPlaybook(input.playbookId);
  if (playbook.channel !== 'email') throw new HandoffError('This kind of job runs on a shared link. Start it from its own screen.');
  const facts = await getFacts(db, student.id);

  const contact = await ctx.lookup.findContact({ playbookId: playbook.id, goal, theirTz: student.their_tz });
  if (!contact) throw new HandoffError(`I couldn't find who to write to for this, and adding an address by hand isn't built yet.`);

  const open = isOpen(now, contact.hours);
  const startAt = nextOpen(now, contact.hours);
  const followUpAt = followUpTime(startAt, contact.hours);
  const offered = new Set([...playbook.defaults.mayShare, ...playbook.defaults.offerShare]);
  // The model sees only facts that are switched on to start with. A fact the student has to turn on
  // herself (her student ID) is never handed to it while the first message is being drafted.
  const usable: SharedFact[] = facts.filter((f) => playbook.defaults.mayShare.includes(f.key) && f.sensitivity === 'normal').map((f) => ({ key: f.key, label: f.label, value: f.value }));

  const out = await ctx.model.plan({
    goal,
    playbook,
    answers: input.answers ?? {},
    student: { firstName: student.first_name, subject: student.subject_pronoun, possessive: student.possessive_pronoun },
    facts: usable,
    now,
    theirTz: student.their_tz,
    counterpartName: contact.name,
    startWhen: open ? 'Now' : `When they open, ${formatTimeShort(startAt, student.their_tz)} their time`,
    followUpTime: formatTimeShort(followUpAt, student.their_tz),
    wakeTime: wakeLabel(student),
  });
  const plan: Plan = PlanSchema.parse({ version: 1, steps: out.steps, reason: 'First plan' });

  // A handoff that is about one of the student's confirmed deadlines is linked to it, so a "yes" can move the date.
  const deadlineId =
    input.deadlineId ??
    (
      await db.query<{ id: string; title: string }>('SELECT id, title FROM deadlines WHERE student_id = $1 AND playbook_id = $2 AND job_id IS NULL ORDER BY due_at', [student.id, playbook.id])
    ).find((d) => goal.toLowerCase().includes(d.title.toLowerCase()))?.id;

  const share: Chip[] = facts
    .filter((f) => offered.has(f.key) && f.sensitivity !== 'locked')
    .map((f) => ({ id: f.key, label: f.label, on: playbook.defaults.mayShare.includes(f.key) && f.sensitivity === 'normal' }));
  const vars = { wakeTime: wakeLabel(student) };
  const detail: JobDetail = {
    who: out.who,
    thing: out.thing,
    bubble: out.bubble,
    answers: input.answers ?? {},
    predicted: out.predicted,
    proposed: {
      share,
      agree: out.options.map((o) => ({ id: o.id, label: o.label, on: true, option: o })),
      wake: playbook.defaults.wakeIf.map((t) => ({ id: t.id, label: fill(t.label, vars), on: true, topic: { ...t, label: fill(t.label, vars) } })),
    },
    followUpAt: followUpAt.toISOString(),
    startAt: startAt.toISOString(),
    memo: {},
    ...(deadlineId ? { deadlineId } : {}),
  };

  const jobId = newId('job');
  if (deadlineId) await db.query('UPDATE deadlines SET job_id = $2 WHERE id = $1 AND student_id = $3', [deadlineId, jobId, student.id]);
  await db.query(
    `INSERT INTO jobs (id, student_id, playbook_id, title, goal, channel, status, summary, detail, first_message, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, 'planned', '', $7::jsonb, $8, $9, $9)`,
    [jobId, student.id, playbook.id, contact.name, goal, playbook.channel, json(detail), out.firstMessage, ts(now)],
  );
  await db.query('INSERT INTO conversations (id, job_id, counterpart_name, counterpart_address, inbound_address, office_hours, created_at) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)', [
    newId('conv'),
    jobId,
    contact.name,
    contact.address,
    `reply-${newToken().toLowerCase()}@in.night-shift.example`,
    json(contact.hours),
    ts(now),
  ]);
  await savePlanVersion(db, jobId, plan, now);
  // In the simulation, a playbook's invented contact can come with invented replies, so the night has someone to talk to.
  const replies = playbook.sample?.replies ?? [];
  if (contact.sample && replies.length > 0 && contact.address.toLowerCase() === playbook.sample?.contact.address.toLowerCase()) {
    const known = await db.one('SELECT address FROM sim_people WHERE address = $1', [contact.address.toLowerCase()]);
    if (!known) await registerSimPerson(db, { address: contact.address, name: contact.name, lines: replies });
  }
  for (const [what, value] of [
    ['address', contact.address],
    ['hours', `Monday to Friday, ${contact.hours.open} to ${contact.hours.close}, their time`],
  ] as const) {
    await db.query('INSERT INTO lookups (job_id, what, value, source_title, source_url, checked_at) VALUES ($1, $2, $3, $4, $5, $6)', [jobId, what, value, contact.sourceTitle, contact.sourceUrl, ts(now)]);
  }
  await addLog(db, { jobId, at: now, step: 'handoff', title: 'Took your handoff', note: goal });
  await addLog(db, { jobId, at: now, step: 'lookup', title: `Looked up the ${out.who}`, note: `Found their address and hours on: ${contact.sourceTitle}.`, data: { url: contact.sourceUrl, sample: contact.sample } });
  const branches = plan.steps.reduce((n, s) => n + s.branches.length, 0);
  await addLog(db, { jobId, at: now, step: 'plan', title: 'Made a plan', note: `${plan.steps.length} steps, with ${branches} branches for yes, no, silence and a surprise.` });
  return jobId;
}

/** "Change it": the student edits the wording of a branch or step. Saved as a new version with the reason. */
export async function studentChangesPlan(ctx: Ctx, jobId: string, edits: { stepId: string; title?: string; branches?: { on: string; then: string }[] }[]): Promise<Plan> {
  const job = await getJob(ctx.db, jobId);
  if (job.status !== 'planned') throw new HandoffError('The plan can only be changed before you approve it.');
  const plan = await latestPlan(ctx.db, jobId);
  const clean = (t: string) => t.replace(/\s+/g, ' ').trim().slice(0, 160);
  const steps: PlanStep[] = plan.steps.map((s) => {
    const e = edits.find((x) => x.stepId === s.id);
    if (!e) return s;
    return {
      ...s,
      title: e.title && clean(e.title) ? clean(e.title) : s.title,
      branches: s.branches.map((b) => {
        const nb = e.branches?.find((x) => x.on === b.on);
        return nb && clean(nb.then) ? { ...b, then: clean(nb.then), optionId: clean(nb.then) === b.then ? b.optionId : null } : b;
      }),
    };
  });
  if (JSON.stringify(steps) === JSON.stringify(plan.steps)) return plan;
  const next: Plan = { version: plan.version + 1, steps, reason: 'You changed it before approving.' };
  await savePlanVersion(ctx.db, jobId, next, ctx.clock.now());
  await addLog(ctx.db, { jobId, at: ctx.clock.now(), step: 'student', title: 'You changed the plan', note: 'Saved as a new version.', data: { version: next.version } });
  return next;
}

/** The student approves the limits and the first message. Only now can anything be sent. */
export async function approveBrief(ctx: Ctx, jobId: string, choice: { share: string[]; agree: string[]; wake: string[]; firstMessage?: string }): Promise<void> {
  const { db } = ctx;
  const now = ctx.clock.now();
  const job = await getJob(db, jobId);
  if (job.status !== 'planned') throw new HandoffError('This job was already approved.');
  // Stop everything is never lifted quietly. The student turns it back on herself, from the Tonight screen.
  if (await isStopAll(db)) throw new HandoffError('Stop everything is on, so nothing new can start. Turn it back on from the Tonight screen first.');
  const playbook = getPlaybook(job.playbook_id);
  const proposed = job.detail.proposed;
  if (!proposed) throw new HandoffError('This job has no plan yet.');
  const facts = await getFacts(db, job.student_id);

  // Some playbooks cap how many new people the student may write to in one day (professors: three).
  // The number comes from the playbook's settings. Counted from the last time she woke up.
  const perDay = playbook.rules.maxNewContactsPerDay;
  if (perDay) {
    const owner = await getStudent(db, job.student_id);
    const today = await db.one<{ n: number }>('SELECT COUNT(*)::int AS n FROM jobs WHERE student_id = $1 AND playbook_id = $2 AND approved_at >= $3', [owner.id, playbook.id, ts(nightStart(now, owner))]);
    if ((today?.n ?? 0) >= perDay) {
      throw new HandoffError(`You have already written to ${perDay} new ${playbook.counterpart}s today. I keep it to ${perDay} a day and never send in bulk, so this one waits until tomorrow.`);
    }
  }

  // Only things the plan offered can be switched on. Nothing else can be slipped in.
  const brief: NightBrief = {
    mayShare: proposed.share.filter((c) => choice.share.includes(c.id)).map((c) => c.id),
    mayAgree: proposed.agree.filter((c) => choice.agree.includes(c.id)).map((c) => c.option),
    mustAsk: playbook.defaults.mustAsk,
    wakeIf: proposed.wake.filter((c) => choice.wake.includes(c.id)).map((c) => c.topic),
  };
  const problems = validateBrief(brief, facts);
  if (problems.length > 0) throw new HandoffError(problems[0]);

  const firstMessage = (choice.firstMessage ?? job.first_message ?? '').trim();
  if (!firstMessage) throw new HandoffError(playbook.rules.studentWritesFirst ? 'For this kind of job you write the first message yourself.' : 'There is no first message to send.');
  if (firstMessage.length > 4000) throw new HandoffError('The first message is too long.');

  await db.query('UPDATE jobs SET brief = $2::jsonb, first_message = $3, approved_at = $4, status = $5, updated_at = $4 WHERE id = $1', [jobId, json(brief), firstMessage, ts(now), 'running']);
  const shared = brief.mayShare.length;
  const agreed = brief.mayAgree.length;
  await addLog(db, {
    jobId,
    at: now,
    step: 'approve',
    title: 'You approved the limits',
    note: `I may share ${shared} thing${shared === 1 ? '' : 's'} and agree to ${agreed}. Anything else waits for you.`,
    data: { brief },
  });
  const startAt = job.detail.startAt ? new Date(job.detail.startAt) : now;
  await enqueue(db, { kind: 'send_first', runAt: startAt > now ? startAt : now, payload: { jobId }, key: `first:${jobId}`, now });
  const student = await getStudent(db, job.student_id);
  await enqueue(db, { kind: 'morning', runAt: nextWake(now, student), payload: { studentId: student.id }, key: `morning:${student.id}:${nextWake(now, student).toISOString()}`, now });
}

// ---------- Controls the student keeps ----------

/** Stop everything. Works immediately: from this moment nothing is sent. */
export async function stopEverything(ctx: Ctx, studentId: string): Promise<void> {
  const now = ctx.clock.now();
  await ctx.db.tx(async (db) => {
    await db.query('UPDATE control SET stop_all = TRUE, stopped_at = $1 WHERE id = 1', [ts(now)]);
    await db.query("UPDATE queue SET status = 'cancelled', finished_at = $1, last_error = 'Stop everything was pressed.' WHERE status = 'pending' AND kind <> 'inbound'", [ts(now)]);
    // Finished jobs are stopped too, so a late message in one of them is never answered after the stop is lifted.
    const jobs = await db.query<{ id: string }>("SELECT id FROM jobs WHERE student_id = $1 AND status IN ('running', 'needs_you', 'done')", [studentId]);
    for (const j of jobs) {
      const job = await getJob(db, j.id);
      const detail = { ...job.detail, stopHeadline: 'You stopped everything.' };
      await updateJob(db, j.id, { status: 'stopped', detail, summary: [detail.settledHeadline, 'You stopped everything.'].filter(Boolean).join(' ') }, now);
      await addLog(db, { jobId: j.id, at: now, step: 'stop', title: 'You stopped everything', note: 'Nothing more will be sent.' });
    }
  });
}

/** Lets new handoffs run again after a stop. Jobs that were stopped stay stopped. */
export async function allowAgain(ctx: Ctx): Promise<void> {
  await ctx.db.query('UPDATE control SET stop_all = FALSE, stopped_at = NULL WHERE id = 1');
}

export async function stopJob(ctx: Ctx, jobId: string): Promise<void> {
  const now = ctx.clock.now();
  const job = await getJob(ctx.db, jobId);
  if (job.status === 'stopped') return;
  const conv = await conversationForJob(ctx.db, jobId);
  await ctx.db.query(`UPDATE queue SET status = 'cancelled', finished_at = $1, last_error = 'This job was stopped.' WHERE status = 'pending' AND kind <> 'inbound' AND (payload->>'jobId' = $2 OR payload->>'conversationId' = $3)`, [ts(now), jobId, conv.id]);
  const detail = { ...job.detail, stopHeadline: 'You stopped this job.' };
  await updateJob(ctx.db, jobId, { status: 'stopped', detail, summary: [detail.settledHeadline, 'You stopped this job.'].filter(Boolean).join(' ') }, now);
  await addLog(ctx.db, { jobId, at: now, step: 'stop', title: 'You stopped this job', note: 'Nothing more will be sent in it.' });
}

/** The student takes the conversation back. The agent sends nothing more in it. */
export async function takeOver(ctx: Ctx, jobId: string): Promise<void> {
  const now = ctx.clock.now();
  const job = await getJob(ctx.db, jobId);
  if (job.status === 'taken_over' || job.status === 'stopped') return;
  const conv = await conversationForJob(ctx.db, jobId);
  await ctx.db.query(`UPDATE queue SET status = 'cancelled', finished_at = $1, last_error = 'The student took over.' WHERE status = 'pending' AND kind <> 'inbound' AND (payload->>'jobId' = $2 OR payload->>'conversationId' = $3)`, [ts(now), jobId, conv.id]);
  const detail = { ...job.detail, stopHeadline: 'You took over this conversation.' };
  await updateJob(ctx.db, jobId, { status: 'taken_over', detail, summary: [detail.settledHeadline, 'You took over this conversation.'].filter(Boolean).join(' ') }, now);
  await addLog(ctx.db, { jobId, at: now, step: 'student', title: 'You took over', note: 'I will not send anything more in this conversation.' });
}

/** The student answers in their own words. It still passes the policy checker: locked data never goes out. */
export async function studentReplies(ctx: Ctx, jobId: string, body: string, itemId?: string): Promise<SendResult> {
  const text = body.trim();
  if (!text) throw new HandoffError('Write your message first.');
  if (text.length > 4000) throw new HandoffError('That message is too long.');
  const now = ctx.clock.now();
  const job = await getJob(ctx.db, jobId);
  const conv = await conversationForJob(ctx.db, jobId);
  const result = await sendMessage(ctx, { conversationId: conv.id, kind: 'student_reply', author: 'student', body: text, inReplyTo: null, approvedByStudent: true, key: `student:${newId('k')}` });
  if (result.sent) {
    const student = await getStudent(ctx.db, job.student_id);
    await addLog(ctx.db, { jobId, conversationId: conv.id, aboutMessageId: result.messageId, at: now, step: 'student', title: `You answered at ${formatTimeShort(now, student.home_tz)}`, note: 'Sent in your own words.' });
    if (itemId) await ctx.db.query("UPDATE items SET status = 'done', resolution = 'You answered.', resolved_at = $2 WHERE id = $1 AND job_id = $3", [itemId, ts(now), jobId]);
    if (job.status === 'needs_you') {
      const open = await ctx.db.one<{ n: number }>("SELECT COUNT(*)::int AS n FROM items WHERE job_id = $1 AND status = 'open' AND kind IN ('decision', 'question', 'wake')", [jobId]);
      if ((open?.n ?? 0) === 0) {
        const detail = { ...job.detail, stopHeadline: undefined };
        await updateJob(ctx.db, jobId, { status: 'running', detail, summary: summarize(detail, 'running', []) || 'You answered. Watching for their reply.' }, now);
      }
    }
    await scheduleSimAfterStudent(ctx, conv);
  }
  return result;
}

/** How long their office stays open, for "Their offices are open for 5 more hours." */
export function hoursLeft(now: Date, hours: OfficeHours): number {
  return Math.floor(minutesUntilClose(now, hours) / 60);
}
