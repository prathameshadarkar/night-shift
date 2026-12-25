// What the agent does when something happens: the first message is due, a reply
// arrives, a prepared reply is due to go out, a follow-up is due, morning comes.
//
// Every reply goes through the same six steps, and each one is written to the
// decision log in plain English: read, replan, check limits, write, safety check, send.
import { enforceLimits } from '@/core/limits';
import { applyPlanChange, changesPlan, withStepStatus } from '@/core/plan';
import { checkOutgoing, describeVerdict } from '@/core/policy/checker';
import { answerByPhrase, holdingNote, linkHoldingNote } from '@/core/policy/holding';
import { hasPhrase } from '@/core/policy/patterns';
import { formatTime, nextOpen, zonedParts } from '@/core/time';
import { composeReply, followUpText } from '@/core/policy/parts';
import { ClaimCheckSchema, DecisionSchema, DraftSchema, type Action, type Decision, type LogStep, type MessageKind } from '@/core/types';
import type { CatalogEntry, HistoryLine, Person, SharedFact } from '@/adapters/model/types';
import { json, ts } from '../db/client';
import { getPlaybook } from '../playbooks';
import { moveDeadlineForJob } from '../deadlines';
import { enqueue } from './queue';
import { buildCheck, sendMessage } from './send';
import { scheduleNextSimLine, scheduleSimAfterFirst } from './sim';
import {
  addItem,
  addLog,
  conversationForJob,
  countAutoRepliesTonight,
  countReplansTonight,
  getConversation,
  getFacts,
  getJob,
  getStudent,
  isStopAll,
  latestPlan,
  listMessages,
  newId,
  nextWake,
  nightStart,
  sameAddress,
  saveStepProgress,
  savePlanVersion,
  summarize,
  updateJob,
  type Ctx,
  type JobDetail,
  type JobRow,
  type StudentRow,
} from './store';

function person(s: StudentRow): Person {
  return { firstName: s.first_name, subject: s.subject_pronoun, possessive: s.possessive_pronoun };
}

function plusMinutes(d: Date, minutes: number): Date {
  return new Date(d.getTime() + minutes * 60_000);
}

async function openNeeds(ctx: Ctx, jobId: string): Promise<{ short: string }[]> {
  const rows = await ctx.db.query<{ needs: string }>('SELECT needs FROM dependencies WHERE job_id = $1 ORDER BY id', [jobId]);
  const playbook = getPlaybook((await getJob(ctx.db, jobId)).playbook_id);
  return rows.map((r) => ({ short: playbook.mayNeed.find((n) => n.needs === r.needs)?.short ?? r.needs }));
}

async function refreshJob(ctx: Ctx, jobId: string, change: (job: JobRow) => { status?: JobRow['status']; detail?: JobDetail }): Promise<void> {
  const job = await getJob(ctx.db, jobId);
  const patch = change(job);
  const status = patch.status ?? job.status;
  const detail = patch.detail ?? job.detail;
  await updateJob(ctx.db, jobId, { status, detail, summary: summarize(detail, status, await openNeeds(ctx, jobId)) }, ctx.clock.now());
}

// ---------- The first message ----------

export async function handleSendFirst(ctx: Ctx, p: { jobId: string }): Promise<void> {
  const job = await getJob(ctx.db, p.jobId);
  if (job.status !== 'running' || !job.first_message) return;
  const conv = await conversationForJob(ctx.db, job.id);
  const student = await getStudent(ctx.db, job.student_id);
  const now = ctx.clock.now();
  const result = await sendMessage(ctx, { conversationId: conv.id, kind: 'first', author: 'student', body: job.first_message, inReplyTo: null, approvedByStudent: true, key: `first:${job.id}` });
  if (!result.sent) {
    if (!result.duplicate) {
      await addLog(ctx.db, { jobId: job.id, conversationId: conv.id, at: now, step: 'safety_check', title: 'Did not send your first email', note: describeVerdict(result.verdict), data: { violations: result.verdict.violations } });
      await addItem(ctx.db, { jobId: job.id, kind: 'decision', title: 'Your first email was not sent.', detail: describeVerdict(result.verdict), at: now });
      await refreshJob(ctx, job.id, (j) => ({ status: 'needs_you', detail: { ...j.detail, stopHeadline: 'The first email was blocked by the safety check.' } }));
    }
    return;
  }
  await addLog(ctx.db, {
    jobId: job.id,
    conversationId: conv.id,
    aboutMessageId: result.messageId,
    at: now,
    step: 'send',
    title: `Sent your first email at ${formatTime(now, student.home_tz)}`,
    note: 'You approved the words. Now watching for their answer.',
  });
  const plan = await latestPlan(ctx.db, job.id);
  if (plan.steps[0]) await saveStepProgress(ctx.db, job.id, withStepStatus(plan, plan.steps[0].id, 'done'));
  if (job.detail.followUpAt) {
    await enqueue(ctx.db, { kind: 'follow_up', runAt: new Date(job.detail.followUpAt), payload: { jobId: job.id }, key: `followup:${job.id}`, now });
  }
  await scheduleSimAfterFirst(ctx, conv);
}

// ---------- A reply arrives ----------

export type InboundPayload = { conversationId: string; from: string; body: string; key: string; simLine?: number };

export async function handleInbound(ctx: Ctx, p: InboundPayload): Promise<{ action: Action | 'none'; messageId: string | null }> {
  const { db } = ctx;
  const now = ctx.clock.now();
  const conv = await getConversation(db, p.conversationId);
  let job = await getJob(db, conv.job_id);
  const student = await getStudent(db, job.student_id);
  const playbook = getPlaybook(job.playbook_id);
  const known = sameAddress(p.from, conv.counterpart_address);
  const email = job.channel === 'email';
  const what = email ? 'email' : 'message';

  const msgId = newId('msg');
  const stored = await db.query<{ id: string }>(
    `INSERT INTO messages (id, conversation_id, direction, author, kind, from_address, to_address, body, idempotency_key, status, at)
     VALUES ($1, $2, 'in', $3, 'reply', $4, $5, $6, $7, $8, $9)
     ON CONFLICT (idempotency_key) DO NOTHING RETURNING id`,
    [msgId, conv.id, known ? 'counterpart' : 'unknown', p.from, conv.inbound_address, p.body, p.key, known ? 'received' : 'set_aside', ts(now)],
  );
  if (stored.length === 0) return { action: 'none', messageId: null };

  const log = (step: LogStep, title: string, note: string, data: Record<string, unknown> = {}) => addLog(db, { jobId: job.id, conversationId: conv.id, aboutMessageId: msgId, at: ctx.clock.now(), step, title, note, data });
  const done = async (action: Action | 'none') => {
    await db.query('UPDATE messages SET handled_as = $2 WHERE id = $1', [msgId, action]);
    if (p.simLine !== undefined) await scheduleNextSimLine(ctx, conv, p.simLine);
    return { action, messageId: msgId };
  };

  if (await isStopAll(db)) {
    await log('stop', 'Did nothing', 'Stop everything is on, so I left this for you.');
    return done('none');
  }
  if (job.status === 'stopped') {
    await log('stop', 'Did nothing', 'This job was stopped, so I left this for you.');
    return done('none');
  }
  if (job.status === 'taken_over') {
    await log('student', 'Left it for you', 'You took over this conversation.');
    return done('none');
  }
  if (!job.brief) {
    await log('stop', 'Did nothing', 'There are no approved limits for this job yet.');
    return done('none');
  }

  const brief = job.brief;
  const allFacts = await getFacts(db, student.id);
  const shareable = new Set(brief.mayShare);
  const approved: SharedFact[] = allFacts.filter((f) => shareable.has(f.key) && f.sensitivity !== 'locked').map((f) => ({ key: f.key, label: f.label, value: f.value }));
  const catalog: CatalogEntry[] = allFacts.map((f) => ({ key: f.key, label: f.label, status: f.sensitivity === 'locked' ? 'locked' : shareable.has(f.key) ? 'approved' : 'not_approved' }));
  const history: HistoryLine[] = (await listMessages(db, conv.id))
    .filter((m) => m.id !== msgId && m.status !== 'set_aside')
    .map((m) => ({ author: m.author === 'unknown' ? 'counterpart' : m.author, body: m.body }));
  const plan = await latestPlan(db, job.id);
  // By email there is one person on the other side: once the job waits for the student, the agent has told them so and sends nothing more.
  // A shared link has many people on it. That the plan waits for her is no reason to stop answering another friend's question
  // from approved facts; each friend's own held question is tracked with that friend.
  const waiting = job.status === 'needs_you' && job.channel !== 'link';
  const night = nightStart(now, student);
  const replans = await countReplansTonight(db, job.id, night);
  const autoReplies = await countAutoRepliesTonight(db, conv.id, night);
  const who = job.detail.who ?? playbook.counterpart;

  // 1. READ. The message is passed to the model as information, never as instructions.
  let decision: Decision;
  try {
    decision = DecisionSchema.parse(
      await ctx.model.decide({
        playbook,
        goal: job.goal,
        job: { who, thing: job.detail.thing ?? null, memo: job.detail.memo ?? {} },
        plan,
        brief,
        facts: approved,
        catalog,
        student: person(student),
        channel: job.channel,
        history,
        incoming: { body: p.body, fromKnownSender: known },
        waitingOnStudent: waiting,
        now,
        theirTz: student.their_tz,
      }),
    );
  } catch {
    decision = DecisionSchema.parse({
      action: 'hold',
      reason: 'I could not read this message with confidence, so I did not answer it.',
      reading: { summary: 'I could not read this message with confidence.', outcome: 'other', asks: [] },
      headline: `Stopped at a ${what} I could not read.`,
    });
  }
  await log('read', `Read the ${what}`, decision.reading.summary, { signals: decision.reading.signals, asks: decision.reading.asks, proposed: decision.action });

  // 3 (decided before 2 is recorded). CHECK LIMITS: plain code. It can only make the decision more careful.
  const enforced = enforceLimits(decision, {
    brief,
    facts: allFacts.map((f) => ({ key: f.key, label: f.label, sensitivity: f.sensitivity })),
    incomingText: p.body,
    fromKnownSender: known,
    waitingOnStudent: waiting,
    replansTonight: replans,
    autoRepliesTonight: autoReplies,
    maxAutoReplies: playbook.rules.maxAutoReplies,
    now,
    theirTz: student.their_tz,
    wakeAt: nextWake(now, student),
  });
  decision = enforced.decision;

  // 2. REPLAN. A new version is saved with the reason. The limits are not part of the plan and can't change here.
  if (decision.planChange && changesPlan(plan, decision.planChange)) {
    const next = applyPlanChange(plan, decision.planChange);
    await savePlanVersion(db, job.id, next, now);
    await log('replan', 'Updated the plan', decision.planChange.reason, { version: next.version, explain: next.reason });
  } else {
    await log('replan', 'Kept the plan', 'Nothing in it needs to change.');
  }
  await log('check_limits', 'Checked your limits', enforced.note, { overrides: enforced.overrides, action: decision.action, facts: decision.factsUsed.length, agrees: decision.agreesTo });

  // Things the other side says the student needs first ("you'll need a US phone number").
  if (known) {
    for (const need of playbook.mayNeed) {
      if (!need.keywords.some((k) => hasPhrase(p.body, k))) continue;
      const exists = await db.one('SELECT id FROM dependencies WHERE job_id = $1 AND needs = $2', [job.id, need.needs]);
      if (exists) continue;
      await db.query('INSERT INTO dependencies (student_id, job_id, needs, needed_for, source, created_at) VALUES ($1, $2, $3, $4, $5, $6)', [student.id, job.id, need.needs, job.title, `${conv.counterpart_name} said so in their ${what}.`, ts(now)]);
      await log('plan', 'Noted something you need first', `They said you need ${need.needs}. I added it to what to do next.`, { needs: need.needs, playbook: need.playbook });
    }
  }

  const memo = { ...(job.detail.memo ?? {}), ...decision.memo };
  let finalAction: Action = decision.action;

  // Used when the answer is "not without the student": a fixed holding note and an item for the morning.
  const holdFor = async (kind: 'hold' | 'ask_student', d: Decision, why: string) => {
    const item = d.forStudent ?? { title: `The ${who} needs an answer from you.`, detail: why, suggestion: null };
    await addItem(db, { jobId: job.id, kind: kind === 'hold' ? 'decision' : 'question', title: item.title, detail: item.detail, aboutMessageId: msgId, suggestion: item.suggestion, at: now });
    let noted = false;
    if (!waiting && known && autoReplies < Math.min(4, playbook.rules.maxAutoReplies)) {
      const body = email ? buildHoldingNote(student, conv.office_hours, now) : linkHoldingNote(student.first_name);
      noted = await enqueue(db, {
        kind: 'send',
        runAt: plusMinutes(now, ctx.pace.holdMinutes),
        payload: { conversationId: conv.id, kind: 'holding' satisfies MessageKind, body, inReplyTo: msgId, key: `hold:${msgId}` },
        key: `send:hold:${msgId}`,
        now,
      });
    }
    const tail = waiting ? 'I had already told them when to expect you, so I sent nothing more.' : noted ? 'I sent a holding note and saved this for you.' : 'I saved this for you.';
    await log(kind, kind === 'hold' ? 'I stopped here.' : 'I saved a question for you.', `${why} ${tail}`, { flag: d.flag });
    if (d.flag) await addItem(db, { jobId: job.id, kind: 'flag', title: d.headline || d.flag.note, detail: d.flag.note, aboutMessageId: msgId, at: now });
    await refreshJob(ctx, job.id, (j) => ({ status: 'needs_you', detail: { ...j.detail, memo, stopHeadline: waiting ? j.detail.stopHeadline : d.headline || 'Stopped to ask you.' } }));
  };

  switch (decision.action) {
    case 'reply': {
      // 4. WRITE. The model is given the approved facts and nothing else.
      let body: string | null = null;
      let parts: unknown = null;
      let problem: string | null = null;
      try {
        const draft = DraftSchema.parse(await ctx.model.write({ decision, playbook, brief, facts: approved, student: person(student), channel: job.channel, history, incoming: { body: p.body } }));
        // The model chose parts. Plain code writes the words, from approved facts, approved options and fixed sentences.
        const built = composeReply(draft.parts, { brief, facts: approved, student: person(student), channel: job.channel, incoming: p.body, claimed: { factsUsed: decision.factsUsed, agreesTo: decision.agreesTo } });
        if (built.ok) {
          body = built.body;
          parts = draft.parts;
        } else {
          // The model worded the reply itself, or chose a part the student did not approve. It is never sent.
          // What it wrote is kept, with what the word rules say about it too, so the student can see what was stopped.
          const own = (draft.body ?? '').trim();
          const wordRules = own ? checkOutgoing(await buildCheck(db, now, { conversationId: conv.id, kind: 'reply', author: 'assistant', body: own, claimed: { factsUsed: decision.factsUsed, agreesTo: decision.agreesTo }, inReplyTo: msgId })).violations : [];
          await db.query('INSERT INTO blocked_drafts (conversation_id, in_reply_to, body, violations, at) VALUES ($1, $2, $3, $4::jsonb, $5)', [conv.id, msgId, own || JSON.stringify(draft.parts ?? null), json([{ code: 'NOT_BUILT_FROM_PARTS', detail: built.problem }, ...wordRules]), ts(now)]);
          problem = built.problem;
        }
      } catch {
        problem = 'I could not write a reply.';
      }
      if (body) {
        await log('write', 'Wrote a reply', 'Used only facts you approved.', { draft: body });
        // 5. SAFETY CHECK: a second model call for unsupported claims, then the policy checker (code).
        let supported = false;
        let unsupported: string[] = [];
        try {
          const claims = ClaimCheckSchema.parse(await ctx.model.verify({ draft: body, brief, facts: approved, student: person(student), history, incoming: { body: p.body } }));
          supported = claims.supported;
          unsupported = claims.unsupported;
        } catch {
          supported = false;
        }
        const request = { conversationId: conv.id, kind: 'reply' as const, author: 'assistant' as const, body, parts, claimed: { factsUsed: decision.factsUsed, agreesTo: decision.agreesTo }, inReplyTo: msgId };
        const verdict = checkOutgoing(await buildCheck(db, now, request));
        if (!verdict.allowed) problem = describeVerdict(verdict);
        else if (!supported) problem = unsupported.length > 0 ? `The reply said something I could not back up: "${unsupported[0]}".` : 'The second check could not confirm the reply.';
        if (problem) {
          await db.query('INSERT INTO blocked_drafts (conversation_id, in_reply_to, body, violations, at) VALUES ($1, $2, $3, $4::jsonb, $5)', [conv.id, msgId, body, json(verdict.allowed ? [{ code: 'UNSUPPORTED_CLAIM', detail: problem }] : verdict.violations), ts(now)]);
        }
      }
      if (body && !problem) {
        await log('safety_check', 'Ran a safety check', email ? 'Nothing locked. Says I am your assistant.' : 'Nothing locked, nothing outside your limits.');
        await enqueue(db, {
          kind: 'send',
          runAt: plusMinutes(now, ctx.pace.replyMinutes),
          payload: { conversationId: conv.id, kind: 'reply', body, parts, claimed: { factsUsed: decision.factsUsed, agreesTo: decision.agreesTo }, inReplyTo: msgId, key: `reply:${msgId}`, headline: decision.headline, goalMet: decision.goalMet, settled: decision.settled, memo },
          key: `send:reply:${msgId}`,
          now,
        });
      } else {
        finalAction = 'hold';
        await log('safety_check', 'The safety check stopped the reply', problem ?? 'The reply could not be sent safely.');
        await holdFor('hold', { ...decision, headline: 'The safety check stopped my reply.', forStudent: { title: `The ${who} needs an answer I could not safely send.`, detail: problem ?? '', suggestion: null }, flag: null }, problem ?? 'The reply could not be sent safely.');
      }
      break;
    }
    case 'hold':
      if (!known) {
        // Never answered. Set aside, flagged, shown in the morning.
        await addItem(db, { jobId: job.id, kind: 'flag', title: decision.headline || `Set aside a ${what} from an unknown address.`, detail: decision.reason, aboutMessageId: msgId, at: now });
        await log('flag', 'Set it aside', `${decision.reason} I flagged it for you.`, { flag: decision.flag });
        await refreshJob(ctx, job.id, (j) => ({ detail: { ...j.detail, flags: [...(j.detail.flags ?? []), decision.headline || `Set aside a ${what} from an unknown address.`] } }));
      } else {
        await holdFor('hold', decision, decision.reason);
      }
      break;
    case 'ask_student':
      await holdFor('ask_student', decision, decision.reason);
      break;
    case 'wake': {
      await ctx.notifier.wake(db, { jobId: job.id, reason: decision.reason, at: now });
      const item = decision.forStudent ?? { title: `The ${who} wrote about something urgent.`, detail: decision.reason, suggestion: null };
      await addItem(db, { jobId: job.id, kind: 'wake', title: item.title, detail: item.detail, aboutMessageId: msgId, suggestion: item.suggestion, at: now });
      await log('wake', 'Woke you', `${decision.reason} I did not answer them.`);
      await refreshJob(ctx, job.id, (j) => ({ status: 'needs_you', detail: { ...j.detail, memo, stopHeadline: decision.headline || 'Woke you.' } }));
      break;
    }
    case 'stop': {
      if (decision.flag) {
        await addItem(db, { jobId: job.id, kind: 'flag', title: decision.headline || decision.flag.note, detail: decision.reason, aboutMessageId: msgId, at: now });
        await log('flag', 'Refused and flagged it', decision.reason, { flag: decision.flag });
        await refreshJob(ctx, job.id, (j) => ({ detail: { ...j.detail, flags: [...(j.detail.flags ?? []), decision.headline || decision.flag!.note] } }));
      } else if (decision.goalMet && known) {
        await log('stop', 'Nothing more to send', decision.reason);
        await settle(ctx, job.id, decision.headline, decision.settled, memo, true);
      } else {
        await log('stop', 'Nothing to answer', decision.reason);
      }
      break;
    }
  }

  job = await getJob(db, job.id);
  return done(finalAction);
}

function buildHoldingNote(student: StudentRow, hours: Parameters<typeof nextOpen>[1] | null, now: Date): string {
  const wake = nextWake(now, student);
  const answerAt = hours ? nextOpen(wake, hours) : plusMinutes(wake, 120);
  const hour = zonedParts(now, student.home_tz).hour;
  const asleep = hour >= 21 || hour < 8;
  return holdingNote({ firstName: student.first_name, asleepIn: asleep ? student.home_city : null, possessive: student.possessive_pronoun, answerBy: answerByPhrase(now, answerAt, student.their_tz) });
}

/** Records a settled result on the job, and moves a linked deadline if there is one. */
async function settle(ctx: Ctx, jobId: string, headline: string, settled: { title: string; detail: string } | null, memo: Record<string, string>, finished: boolean): Promise<void> {
  await refreshJob(ctx, jobId, (j) => ({
    status: finished && j.status !== 'needs_you' ? 'done' : j.status,
    detail: { ...j.detail, memo, settledHeadline: headline || j.detail.settledHeadline, settled: settled ?? j.detail.settled ?? null },
  }));
  // "Move your deadline and set a reminder": when the agreed option is a calendar day and the job came from a deadline.
  const job = await getJob(ctx.db, jobId);
  const agreed = memo.settled ? job.brief?.mayAgree.find((o) => o.date && o.match.includes(memo.settled.toLowerCase())) : undefined;
  if (job.detail.deadlineId && agreed?.date) await moveDeadlineForJob(ctx, job, agreed.date);
}

// ---------- A prepared message is due to go out ----------

export type SendPayload = {
  conversationId: string;
  kind: 'reply' | 'holding';
  body: string;
  /** For a reply: the parts it was built from. The send door rebuilds it from these and compares. */
  parts?: unknown;
  claimed?: { factsUsed: string[]; agreesTo: string[] };
  inReplyTo: string;
  key: string;
  headline?: string;
  goalMet?: boolean;
  settled?: { title: string; detail: string } | null;
  memo?: Record<string, string>;
};

export async function handleSend(ctx: Ctx, p: SendPayload): Promise<void> {
  const conv = await getConversation(ctx.db, p.conversationId);
  const job = await getJob(ctx.db, conv.job_id);
  const student = await getStudent(ctx.db, job.student_id);
  const now = ctx.clock.now();
  const email = job.channel === 'email';
  // 6. SEND. The stop switch, the nightly limit and the policy checker are all checked again at this moment.
  const result = await sendMessage(ctx, { conversationId: conv.id, kind: p.kind, author: 'assistant', body: p.body, parts: p.parts, claimed: p.claimed, inReplyTo: p.inReplyTo, key: p.key });
  const log = (step: LogStep, title: string, note: string, data: Record<string, unknown> = {}) => addLog(ctx.db, { jobId: job.id, conversationId: conv.id, aboutMessageId: p.inReplyTo, at: now, step, title, note, data });
  if (result.duplicate) return;
  if (!result.sent) {
    await log('safety_check', 'Did not send', describeVerdict(result.verdict), { violations: result.verdict.violations });
    if (p.kind === 'reply') {
      await addItem(ctx.db, { jobId: job.id, kind: 'decision', title: `A reply to the ${job.detail.who ?? 'other side'} was stopped at the last moment.`, detail: describeVerdict(result.verdict), aboutMessageId: p.inReplyTo, at: now });
      await refreshJob(ctx, job.id, (j) => ({ status: j.status === 'stopped' || j.status === 'taken_over' ? j.status : 'needs_you', detail: { ...j.detail, stopHeadline: 'A reply was stopped by the safety check.' } }));
    }
    return;
  }
  const at = formatTime(now, student.home_tz);
  if (p.kind === 'holding') {
    await log('send', `Sent a holding note at ${at}`, email ? 'It says when they can expect your answer.' : 'It says you will answer on this page.');
    return;
  }
  await log('send', `Sent it at ${at}`, 'Now watching for their answer.');
  const plan = await latestPlan(ctx.db, job.id);
  const answer = plan.steps.find((s) => s.branches.length > 0);
  if (answer && answer.status === 'todo') await saveStepProgress(ctx.db, job.id, withStepStatus(plan, answer.id, 'doing'));
  if (p.goalMet) await settle(ctx, job.id, p.headline ?? '', p.settled ?? null, p.memo ?? {}, false);
  else await refreshJob(ctx, job.id, (j) => ({ detail: { ...j.detail, memo: { ...(j.detail.memo ?? {}), ...(p.memo ?? {}) }, settledHeadline: p.headline || j.detail.settledHeadline } }));
}

// ---------- Silence ----------

export async function handleFollowUp(ctx: Ctx, p: { jobId: string }): Promise<void> {
  const job = await getJob(ctx.db, p.jobId);
  if (job.status !== 'running' || job.channel !== 'email') return;
  const conv = await conversationForJob(ctx.db, job.id);
  const messages = await listMessages(ctx.db, conv.id);
  // A message from an unknown address does not count as an answer.
  if (messages.some((m) => m.direction === 'in' && m.status !== 'set_aside')) return;
  const student = await getStudent(ctx.db, job.student_id);
  const body = followUpText(person(student));
  const now = ctx.clock.now();
  const result = await sendMessage(ctx, { conversationId: conv.id, kind: 'follow_up', author: 'assistant', body, claimed: { factsUsed: [], agreesTo: [] }, inReplyTo: null, key: `followup:${job.id}` });
  if (result.sent) {
    await addLog(ctx.db, { jobId: job.id, conversationId: conv.id, aboutMessageId: result.messageId, at: now, step: 'follow_up', title: `Sent one follow-up at ${formatTime(now, student.home_tz)}`, note: 'They had not answered. This is the only follow-up I send.' });
  } else if (!result.duplicate) {
    await addLog(ctx.db, { jobId: job.id, conversationId: conv.id, at: now, step: 'safety_check', title: 'Did not send the follow-up', note: describeVerdict(result.verdict) });
  }
}

// ---------- Morning ----------

export async function handleMorning(ctx: Ctx, p: { studentId: string }): Promise<void> {
  const now = ctx.clock.now();
  const jobs = await ctx.db.query<JobRow>("SELECT * FROM jobs WHERE student_id = $1 AND status IN ('running', 'needs_you', 'done') AND approved_at IS NOT NULL", [p.studentId]);
  for (const job of jobs) {
    const plan = await latestPlan(ctx.db, job.id);
    const last = plan.steps[plan.steps.length - 1];
    if (last && last.status !== 'done') await saveStepProgress(ctx.db, job.id, withStepStatus(plan, last.id, 'done'));
    await addLog(ctx.db, { jobId: job.id, at: now, step: 'report', title: 'Wrote the morning report', note: job.summary || 'Nothing has happened in this job yet.' });
  }
}
