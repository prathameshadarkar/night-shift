// A plan with friends, on the same shared link as roommates: "work out who can
// meet me at the airport". Friends tap the link, answer the same fixed questions,
// and can ask the assistant about the plan. Nothing here is special to one
// playbook: the questions and the wording come from the playbook's settings file.
//
// What the agent may do, if the student allows it: settle on the first friend who
// said yes, say so on the page, and move to another friend who already said yes
// when someone drops out. Each move is a new plan version with its reason, at most
// three a night. It never settles on someone who did not say yes.
//
// A private fact (flight details) goes only to the friend who was chosen, and only
// when the student approves it herself. The agent never sends it.
//
// When the agent has nobody it may move to, or has changed the plan three times in
// one night, the job is marked "needs you" and a decision is put in the morning
// list. The morning list shows it with a link to this job's own screen, not with the
// reply buttons that are built for email. The agent carries on as soon as a friend
// says yes, or, after the three-changes stop, when she asks it to settle again.
import { MAX_REPLANS_PER_NIGHT } from '@/core/plan';
import { fill, type LinkQuestion } from '@/core/playbooks/schema';
import { validateBrief } from '@/core/policy/checker';
import { dayTokens, findLockedData } from '@/core/policy/patterns';
import { formatLongDay, formatTime } from '@/core/time';
import { PlanSchema, type NightBrief, type Plan } from '@/core/types';
import { json, ts, type Db } from '../db/client';
import { enqueue } from '../engine/queue';
import type { SendResult } from '../engine/send';
import { sendMessage } from '../engine/send';
import {
  addItem,
  addLog,
  countReplansTonight,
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
  saveStepProgress,
  updateJob,
  type Ctx,
  type JobDetail,
  type StudentRow,
} from '../engine/store';
import { answersOf, linkForJob, linkState, listVisitors, openQuestions, type LinkRow, type VisitorRow } from '../links/engine';
import { getPlaybook } from '../playbooks';

export class FriendsError extends Error {
  constructor(
    readonly code: 'empty' | 'too_long' | 'exists' | 'stopped' | 'not_found' | 'locked' | 'off' | 'question' | 'nobody' | 'no_fact' | 'not_sent',
    message: string,
  ) {
    super(message);
  }
}

function cap(text: string): string {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

function numberWord(n: number): string {
  return ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][n] ?? String(n);
}

function wakeLabel(student: StudentRow): string {
  const [h, m] = student.wake_time.split(':').map(Number);
  return m === 0 ? `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}` : `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/** Questions the agent may settle: the ones whose settings say how to name the chosen person. */
function settleable(link: LinkRow): LinkQuestion[] {
  return link.questions.filter((q) => q.settled && q.options.some((o) => o.id === 'yes'));
}

/** The day in her own words ("on August 12" gives "August 12"). Code reads it; nothing is guessed. Null when she named none. */
function dayFromGoal(goal: string): string | null {
  const token = dayTokens(goal).find((d) => /^[a-z]+ \d{1,2}$/.test(d)) ?? null;
  return token ? token.replace(/\b[a-z]/g, (c) => c.toUpperCase()) : null;
}

/** Every "August 12"-style day in a piece of text, written the same way as dayFromGoal writes it. */
function monthDays(text: string): string[] {
  return dayTokens(text)
    .filter((d) => /^[a-z]+ \d{1,2}$/.test(d))
    .map((d) => d.replace(/\b[a-z]/g, (c) => c.toUpperCase()));
}

const pickKey = (questionId: string) => `pick:${questionId}`;
const lostKey = (questionId: string) => `lost:${questionId}`;
const sharedKey = (questionId: string) => `shared:${questionId}`;
/** The morning-list title for the three-changes stop. */
const STOPPED_TITLE = 'The plan with your friends keeps changing.';
const STOPPED_NOTE = `The plan with your friends changed ${numberWord(MAX_REPLANS_PER_NIGHT)} times in one night, so I stopped changing it.`;

/** Messages on this job's link that the student asked to be woken for, and has not dealt with yet. */
async function wakeItems(db: Db, jobId: string): Promise<{ id: string; about_message_id: string }[]> {
  return db.query("SELECT id, about_message_id FROM items WHERE job_id = $1 AND kind = 'wake' AND status <> 'done' AND about_message_id IS NOT NULL ORDER BY created_at, id", [jobId]);
}

/** Everyone the private fact was sent to, by visitor id. It is never forgotten: once sent, a person has it. */
function sentTo(memo: Record<string, string> | undefined, questionId: string): string[] {
  return (memo?.[sharedKey(questionId)] ?? '').split(',').filter(Boolean);
}

export async function activeFriendsLink(db: Db, studentId: string, playbookId: string): Promise<LinkRow | null> {
  return db.one<LinkRow>(
    "SELECT l.* FROM links l JOIN jobs j ON j.id = l.job_id WHERE j.student_id = $1 AND j.playbook_id = $2 AND l.kind = 'friends' AND j.status IN ('running', 'needs_you') ORDER BY l.created_at DESC LIMIT 1",
    [studentId, playbookId],
  );
}

// ---------- the student makes the link ----------

async function saveFact(db: Db, studentId: string, key: string, label: string, raw: string | null | undefined, now: Date): Promise<void> {
  const value = (raw ?? '').replace(/\s+/g, ' ').trim();
  if (!value) return;
  if (value.length > 160) throw new FriendsError('too_long', `Keep "${label}" under 160 characters.`);
  // Passport, visa, bank and ID numbers are never stored, here or anywhere.
  if (findLockedData(value).length > 0) throw new FriendsError('locked', 'That looks like a passport, ID, card or bank number. Night Shift never stores those.');
  await db.query(
    `INSERT INTO facts (student_id, key, label, value, sensitivity, aliases, saved_at) VALUES ($1, $2, $3, $4, 'normal', '[]'::jsonb, $5)
     ON CONFLICT (student_id, key) DO UPDATE SET value = EXCLUDED.value, saved_at = EXCLUDED.saved_at`,
    [studentId, key, label, value, ts(now)],
  );
}

export type FriendsInput = {
  studentId: string;
  playbookId: string;
  goal: string;
  /** Keys of the facts the assistant may tell friends who ask. Only ones the playbook offers count. */
  share?: string[];
  /** May the agent settle on a friend who said yes, and move to another if one drops out? Default yes. */
  decide?: boolean;
  /** Things the student types for this plan. They are saved as her facts, where she can see, edit and delete them. */
  facts?: { key: string; label: string; value: string }[];
};

/** Makes the job and its link. Nothing is sent: the student shares the link herself. */
export async function createFriendsJob(ctx: Ctx, input: FriendsInput): Promise<{ jobId: string; token: string }> {
  const goal = (input.goal ?? '').replace(/\s+/g, ' ').trim();
  if (!goal) throw new FriendsError('empty', 'Say what you want sorted out first.');
  if (goal.length > 600) throw new FriendsError('too_long', 'Keep it to a few sentences.');
  const playbook = getPlaybook(input.playbookId);
  const cfg = playbook.link;
  if (playbook.channel !== 'link' || !cfg || playbook.id === 'roommates') throw new FriendsError('not_found', 'That kind of job does not run on a friends link.');

  return ctx.db.tx(async (db) => {
    const now = ctx.clock.now();
    const student = await getStudent(db, input.studentId);
    if (await isStopAll(db)) throw new FriendsError('stopped', 'Stop everything is on. Turn it back on from the Tonight screen first.');
    if (await activeFriendsLink(db, student.id, playbook.id)) throw new FriendsError('exists', 'You already have a link for this. Switch it off before making another.');

    // The day comes from her own words ("on August 12"). Code reads it; nothing is guessed.
    const dayLabel = dayFromGoal(goal);
    const offered = new Set([...playbook.defaults.mayShare, cfg.onlyForChosen?.fact ?? '']);
    for (const f of input.facts ?? []) if (offered.has(f.key)) await saveFact(db, student.id, f.key, f.label, f.value, now);

    const facts = await getFacts(db, student.id);
    const mayShare = new Set(playbook.defaults.mayShare);
    const wanted = (input.share ?? playbook.defaults.mayShare).filter((k) => mayShare.has(k) && facts.some((f) => f.key === k && f.sensitivity === 'normal'));
    // A saved date that is not the day she just wrote would have friends told two different days. It is left out, and she is told.
    const clash = dayLabel ? facts.filter((f) => wanted.includes(f.key) && monthDays(f.value).length > 0 && !monthDays(f.value).includes(dayLabel)) : [];
    const share = wanted.filter((k) => !clash.some((f) => f.key === k));
    const dayNote = clash.map((f) => `Your saved ${f.label.toLowerCase()} is ${f.value}, but you asked about ${dayLabel}. Friends are asked about ${dayLabel}, and I will not tell them the saved one. You can correct it on the Facts screen.`).join(' ');
    const brief: NightBrief = { mayShare: share, mayAgree: [], mustAsk: playbook.defaults.mustAsk, wakeIf: playbook.defaults.wakeIf };
    const problems = validateBrief(brief, facts);
    if (problems.length > 0) throw new Error(problems[0]);

    const lands = student.subject_pronoun === 'they' ? 'land' : 'lands';
    const vars = { firstName: student.first_name, subject: student.subject_pronoun, possessive: student.possessive_pronoun, day: dayLabel ? `on ${dayLabel}` : `when ${student.subject_pronoun} ${lands}` };
    const questions: LinkQuestion[] = cfg.questions.map((q) => ({ ...q, text: fill(q.text, vars) }));

    const planned = await ctx.model.plan({
      goal,
      playbook,
      answers: {},
      student: { firstName: student.first_name, subject: student.subject_pronoun, possessive: student.possessive_pronoun },
      facts: [],
      now,
      theirTz: student.their_tz,
      counterpartName: playbook.name,
      startWhen: 'Now',
      followUpTime: '',
      wakeTime: wakeLabel(student),
    });
    const plan = PlanSchema.parse({ version: 1, steps: planned.steps.map((s, i) => ({ ...s, status: i === 0 ? 'done' : s.status })), reason: 'First plan' });

    const jobId = newId('job');
    const token = newToken();
    const decide = input.decide !== false;
    const detail: JobDetail = { who: playbook.counterpart, thing: playbook.things[0] ?? null, bubble: planned.bubble, memo: { decide: decide ? 'yes' : 'no', day: vars.day, ...(dayNote ? { dayNote } : {}) }, progress: null, linkToken: token };
    await db.query(
      `INSERT INTO jobs (id, student_id, playbook_id, title, goal, channel, status, summary, detail, brief, first_message, approved_at, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, 'link', 'running', $6, $7::jsonb, $8::jsonb, NULL, $9, $9, $9)`,
      [jobId, student.id, playbook.id, playbook.name, goal, 'Your link is ready. Nobody has tapped it yet.', json(detail), json(brief), ts(now)],
    );
    await savePlanVersion(db, jobId, plan, now);
    await db.query(
      `INSERT INTO links (id, token, job_id, kind, what, questions, preferences, expires_at, delete_after_days, created_at)
       VALUES ($1, $2, $3, 'friends', $4, $5::jsonb, '[]'::jsonb, $6, $7, $8)`,
      [newId('link'), token, jobId, fill(cfg.what ?? playbook.name.toLowerCase(), vars), json(questions), ts(new Date(now.getTime() + cfg.expiresAfterHours * 3_600_000)), Math.round(cfg.deleteAfterDays), ts(now)],
    );
    await addLog(db, { jobId, at: now, step: 'handoff', title: 'Took your handoff', note: goal });
    await addLog(db, { jobId, at: now, step: 'plan', title: `Wrote ${numberWord(questions.length)} questions`, note: 'Every friend who taps the link is asked the same ones.', data: { link: { kind: 'created' } } });
    const privateNote = cfg.onlyForChosen ? ` Your ${cfg.onlyForChosen.label} stay private until you send them yourself.` : '';
    await addLog(db, {
      jobId,
      at: now,
      step: 'approve',
      title: 'You approved the limits',
      note: `I may answer questions about ${numberWord(share.length)} thing${share.length === 1 ? '' : 's'} you chose. ${decide ? 'I may settle on a friend who says yes, and move to another who said yes if one drops out.' : 'I will not settle anything. I will only tell you who said yes.'}${privateNote}`,
      data: { brief, decide },
    });
    if (dayNote) await addLog(db, { jobId, at: now, step: 'check_limits', title: 'Left a saved date out', note: dayNote });
    // The morning report, a minute before she wakes, as for the roommate link.
    const wake = nextWake(now, student);
    const at = new Date(wake.getTime() - 60_000);
    await enqueue(db, { kind: 'link_event', runAt: at > now ? at : wake, payload: { type: 'summary', jobId }, key: `link-summary:${jobId}:${wake.toISOString()}`, now });
    return { jobId, token };
  });
}

// ---------- a friend finishes, or changes an answer ----------

function answerNote(link: LinkRow, answers: Record<string, string>): string {
  return link.questions
    .map((q) => q.options.find((o) => o.id === answers[q.id]))
    .filter((o): o is NonNullable<typeof o> => !!o)
    .map((o) => `${o.shown ?? o.label}.`)
    .join(' ');
}

/** Called by the link engine when a friend has answered every question. */
export async function friendFinished(ctx: Ctx, link: LinkRow, visitor: VisitorRow): Promise<void> {
  const answers = await answersOf(ctx.db, visitor.id);
  await addLog(ctx.db, {
    jobId: link.job_id,
    at: ctx.clock.now(),
    step: 'read',
    title: `${visitor.first_name} answered`,
    note: answerNote(link, answers),
    data: { link: { kind: 'finished', visitorId: visitor.id, visitor: visitor.first_name } },
  });
  await refreshFriendsJob(ctx, link.job_id);
}

/** A friend who already answered changes their mind ("I can't make it after all"). */
export async function changeAnswer(ctx: Ctx, visitorId: string, questionId: string, optionId: string): Promise<void> {
  await changeAnswers(ctx, visitorId, { [questionId]: optionId });
}

/**
 * Several answers changed in one go count as one change: the plan is worked out
 * once, after all of them are saved. Either every answer is valid or none is saved.
 */
export async function changeAnswers(ctx: Ctx, visitorId: string, changes: Record<string, string>): Promise<{ changed: number }> {
  return ctx.db.tx(async (db) => {
    const now = ctx.clock.now();
    const visitor = await db.one<VisitorRow>('SELECT * FROM link_visitors WHERE id = $1', [visitorId]);
    if (!visitor) throw new FriendsError('not_found', 'Start again from the link.');
    const link = (await db.one<LinkRow>('SELECT * FROM links WHERE id = $1', [visitor.link_id]))!;
    if (link.kind !== 'friends') throw new FriendsError('question', "Answers on this link can't be changed after they are sent.");
    if ((await linkState(db, link, now)) !== 'open') throw new FriendsError('off', 'This link is closed.');
    if (visitor.status !== 'finished') throw new FriendsError('question', 'Finish the questions first.');
    const before = await answersOf(db, visitor.id);
    const picked: { questionId: string; optionId: string; shown: string }[] = [];
    for (const [questionId, optionId] of Object.entries(changes)) {
      const question = link.questions.find((q) => q.id === questionId);
      const option = question?.options.find((o) => o.id === optionId);
      if (!question || !option) throw new FriendsError('question', 'Pick one of the answers shown.');
      if (before[questionId] !== optionId) picked.push({ questionId, optionId, shown: option.shown ?? option.label });
    }
    if (picked.length === 0) return { changed: 0 };
    for (const c of picked) await db.query('UPDATE link_answers SET value = $3, at = $4 WHERE visitor_id = $1 AND question_id = $2', [visitor.id, c.questionId, c.optionId, ts(now)]);
    await addLog(db, {
      jobId: link.job_id,
      at: now,
      step: 'read',
      title: picked.length === 1 ? `${visitor.first_name} changed an answer` : `${visitor.first_name} changed ${numberWord(picked.length)} answers`,
      note: picked.map((c) => `${c.shown}.`).join(' '),
      data: { link: { kind: 'changed', visitorId: visitor.id, visitor: visitor.first_name } },
    });
    await refreshFriendsJob({ ...ctx, db }, link.job_id);
    return { changed: picked.length };
  });
}

// ---------- settling the plan, and replanning when something changes ----------

/**
 * Rebuilds the job from the friends' answers. Called after every answer and every
 * change. It only writes to the log when something actually changed.
 */
export async function refreshFriendsJob(ctx: Ctx, jobId: string): Promise<void> {
  const { db } = ctx;
  const now = ctx.clock.now();
  const link = await linkForJob(db, jobId);
  if (!link || link.kind !== 'friends') return;
  const job = await getJob(db, jobId);
  const student = await getStudent(db, job.student_id);
  const playbook = getPlaybook(job.playbook_id);
  const visitors = await listVisitors(db, link.id);
  const progress = visitors.length > 0 ? { done: visitors.filter((v) => v.status !== 'started').length, total: visitors.length } : null;

  if (job.status === 'stopped' || job.status === 'taken_over') {
    await updateJob(db, jobId, { detail: { ...job.detail, progress }, summary: job.status === 'stopped' ? 'You stopped this job. The link is switched off.' : 'You took this over. The link is switched off.' }, now);
    return;
  }

  const finished = visitors.filter((v) => v.status === 'finished').sort((a, b) => new Date(a.finished_at ?? 0).getTime() - new Date(b.finished_at ?? 0).getTime() || a.seq - b.seq);
  const answers = new Map<string, Record<string, string>>();
  for (const v of finished) answers.set(v.id, await answersOf(db, v.id));
  const nameOf = (id: string | null | undefined) => visitors.find((v) => v.id === id)?.first_name ?? 'A friend';
  const memo: Record<string, string> = { ...(job.detail.memo ?? {}) };
  const decide = memo.decide !== 'no';
  const vars = { firstName: student.first_name, day: memo.day ?? '' };
  const questions = settleable(link);

  // Who is chosen for each question: keep the current person while they still say yes, otherwise the first other "yes".
  // After three changes in one night the agent stops choosing: it keeps who is still in, and picks nobody new until she asks.
  const stopped = memo.stopped === 'yes';
  const moves: string[] = [];
  const losses: string[] = [];
  const firsts: string[] = [];
  const lostNow: Record<string, string> = {};
  const next: Record<string, string | null> = {};
  for (const q of questions) {
    const yes = finished.filter((v) => answers.get(v.id)?.[q.id] === 'yes');
    const current = memo[pickKey(q.id)] || null;
    const stillYes = !!current && yes.some((v) => v.id === current);
    const pick = !decide ? null : stillYes ? current : stopped ? null : (yes[0]?.id ?? null);
    next[q.id] = pick;
    if (!decide) continue;
    if (stopped) {
      if (current && !pick) lostNow[q.id] = `${nameOf(current)} is no longer in the plan.`;
      continue;
    }
    // Someone the safety check blocked is out of the plan, and the reason says so plainly.
    const out = visitors.find((v) => v.id === current)?.status === 'blocked' ? `I blocked ${nameOf(current)} after a message I did not trust, so ${nameOf(current)} is out of the plan.` : null;
    if (current && pick && pick !== current) moves.push(out ? `${out} ${fill(q.settledYou ?? q.settled ?? '', { ...vars, name: nameOf(pick) })} ${nameOf(pick)} had already said yes.` : fill(q.moved ?? '{name} takes over from {old}.', { ...vars, old: nameOf(current), name: nameOf(pick) }));
    else if (current && !pick) {
      const text = out ? `${out} Nobody else has said yes.` : fill(q.lost ?? '{old} dropped out, and nobody else said yes.', { ...vars, old: nameOf(current) });
      losses.push(text);
      lostNow[q.id] = text;
    } else if (!current && pick) firsts.push(fill(q.settledYou ?? q.settled ?? '', { ...vars, name: nameOf(pick) }));
  }

  if (moves.length > 0 || losses.length > 0) {
    // Something the agent had settled changed. That is a replan: a new plan version with the reason, at most three a night.
    const replans = await countReplansTonight(db, jobId, nightStart(now, student));
    if (replans >= MAX_REPLANS_PER_NIGHT) {
      // Too many changes for one night. Nobody new is chosen: whoever dropped out is simply out, and it waits for her.
      for (const q of questions) {
        const current = memo[pickKey(q.id)];
        if (current && next[q.id] !== current) {
          next[q.id] = null;
          lostNow[q.id] = `${nameOf(current)} is no longer in the plan.`;
        }
      }
      memo.stopped = 'yes';
      await addLog(db, { jobId, at: now, step: 'hold', title: 'I stopped here.', note: `${STOPPED_NOTE} ${Object.values(lostNow).join(' ')} I saved this for you and did not wake you. You can ask me to settle it again.` });
    } else {
      const reason = [...moves, ...losses].join(' ');
      const plan = await latestPlan(db, jobId);
      const steps = plan.steps.map((s) => (s.branches.length > 0 && s.status === 'todo' ? { ...s, status: 'doing' as const } : s));
      const changed: Plan = { version: plan.version + 1, steps, reason };
      await savePlanVersion(db, jobId, changed, now);
      await addLog(db, { jobId, at: now, step: 'replan', title: 'Updated the plan', note: reason, data: { version: changed.version, explain: reason, link: { kind: 'replanned' } } });
      memo.planChangedAt = formatTime(now, student.home_tz);
      if (losses.length > 0) {
        await addLog(db, { jobId, at: now, step: 'hold', title: 'Nobody to move to', note: `${losses.join(' ')} I saved this for you and did not wake you. The link is still open, and I will settle on the next friend who says yes.` });
      }
    }
  }
  if (firsts.length > 0) {
    await addLog(db, { jobId, at: now, step: 'check_limits', title: 'Settled it inside your limits', note: firsts.join(' '), data: { link: { kind: 'settled' } } });
    const plan = await latestPlan(db, jobId);
    const steps = plan.steps.map((s) => (s.branches.length > 0 && s.status !== 'dropped' ? { ...s, status: 'doing' as const } : s));
    await saveStepProgress(db, jobId, { ...plan, steps });
  }

  for (const q of questions) {
    const pick = next[q.id];
    if (pick) {
      memo[pickKey(q.id)] = pick;
      // Someone is in place again, so what was lost no longer needs saying.
      delete memo[lostKey(q.id)];
    } else {
      delete memo[pickKey(q.id)];
      if (lostNow[q.id]) memo[lostKey(q.id)] = lostNow[q.id];
    }
  }

  // It needs her while the agent has stopped choosing, or while something it had settled has nobody.
  // This is worked out afresh every time from what is saved, so a page refresh can't undo it.
  const lostTexts = questions.map((q) => memo[lostKey(q.id)]).filter((t): t is string => !!t);
  const needsHer = memo.stopped === 'yes' || lostTexts.length > 0;
  // A saved decision stays in the morning list only while what it says is still true.
  const stillTrue = new Set([...lostTexts, ...(memo.stopped === 'yes' ? [STOPPED_TITLE] : [])]);
  for (const item of await db.query<{ id: string; title: string }>("SELECT id, title FROM items WHERE job_id = $1 AND kind = 'decision' AND status IN ('open', 'later')", [jobId])) {
    if (stillTrue.has(item.title)) continue;
    await db.query("UPDATE items SET status = 'done', resolution = $3, resolved_at = $2 WHERE id = $1", [item.id, ts(now), needsHer ? 'The plan changed again.' : 'A friend said yes.']);
  }
  // While it needs her there is always exactly one such decision waiting, so Tonight and the morning list never disagree.
  if (needsHer) {
    const waitingForHer = await db.one("SELECT id FROM items WHERE job_id = $1 AND kind = 'decision' AND status IN ('open', 'later') LIMIT 1", [jobId]);
    if (!waitingForHer) {
      const item =
        memo.stopped === 'yes'
          ? { title: STOPPED_TITLE, detail: [STOPPED_NOTE, ...lostTexts, 'Have a look at who said yes, then ask me to settle it again.'].join(' ') }
          : { title: lostTexts[0], detail: 'There is nobody I may move to. Your link is still open, and I settle on the next friend who says yes.' };
      await addItem(db, { jobId, kind: 'decision', ...item, at: now });
    }
  }

  // Something she asked to be woken for arrived on the link. The morning list's buttons are built for email, so the
  // message is also kept with the friend who wrote it, where she can read it on this job's screen and answer that one friend.
  const urgent: string[] = [];
  for (const item of await wakeItems(db, jobId)) {
    const from = await db.one<{ visitor_id: string; first_name: string; body: string }>(
      'SELECT v.id AS visitor_id, v.first_name, m.body FROM messages m JOIN link_visitors v ON v.conversation_id = m.conversation_id WHERE m.id = $1 AND v.link_id = $2',
      [item.about_message_id, link.id],
    );
    if (!from) continue;
    const saved = await db.one<{ status: string }>('SELECT status FROM link_questions WHERE message_id = $1', [item.about_message_id]);
    if (saved?.status === 'answered') {
      // She has answered that friend herself, so it no longer waits for her.
      await db.query("UPDATE items SET status = 'done', resolution = 'You answered.', resolved_at = $2 WHERE id = $1", [item.id, ts(now)]);
      continue;
    }
    if (!saved) await db.query('INSERT INTO link_questions (id, visitor_id, message_id, asked, created_at) VALUES ($1, $2, $3, $4, $5)', [newId('lq'), from.visitor_id, item.about_message_id, from.body, ts(now)]);
    urgent.push(`${from.first_name} wrote about something you asked to be woken for.`);
  }

  // What she should know first: a message she asked to be woken for, that the agent stopped choosing, and anything that was settled and is now open again.
  const attention = [...urgent, memo.stopped === 'yes' ? STOPPED_NOTE : '', ...questions.map((q) => memo[lostKey(q.id)] ?? '')].filter(Boolean).join(' ');
  if (attention) memo.attention = attention;
  else delete memo.attention;

  const main = questions[0];
  const lineFor = (template: 'settled' | 'settledYou') =>
    questions
      .filter((q) => next[q.id])
      .map((q) => fill(q[template] ?? q.settled ?? '', { ...vars, name: nameOf(next[q.id]) }))
      .filter(Boolean)
      .join(' ');
  const pagePlan = lineFor('settled');
  const yourPlan = lineFor('settledYou');
  if (pagePlan) memo.planLine = pagePlan;
  else delete memo.planLine;

  const waiting = (await openQuestions(db, link.id)).length;
  let base: string;
  if (visitors.length === 0) base = link.disabled ? 'The link is switched off.' : 'Your link is ready. Nobody has tapped it yet.';
  else if (attention) base = [attention, yourPlan].filter(Boolean).join(' ');
  else if (yourPlan) base = yourPlan;
  else if (!decide) base = `${cap(numberWord(finished.length))} ${finished.length === 1 ? 'friend has' : 'friends have'} answered. I have not settled anything, as you asked.`;
  else base = finished.length === 0 ? `${cap(numberWord(visitors.length))} ${visitors.length === 1 ? 'friend has' : 'friends have'} tapped the link. Nobody has finished yet.` : 'Nobody has said yes yet.';
  const summary = waiting === 0 ? base : `${base} ${waiting === 1 ? 'One question is waiting for your answer.' : `${cap(numberWord(waiting))} questions are waiting for your answer.`}`;

  // The line for the morning report. Before the first morning there is one only when the main thing is settled.
  const title = playbook.shortTitle ?? playbook.name;
  const settled =
    main && next[main.id]
      ? { title: playbook.result?.title ?? `${title}: sorted`, detail: [yourPlan, attention].filter(Boolean).join(' ') }
      : memo.summed === 'yes'
        ? { title: `${title}: nothing settled yet`, detail: base }
        : null;
  // One friend's held question must not put the whole job on hold: it waits on the result screen, with the friend who asked.
  // The job is on hold only for the two things above.
  const status = job.status === 'running' || job.status === 'needs_you' ? (needsHer ? 'needs_you' : 'running') : job.status;
  const detail: JobDetail = { ...job.detail, memo, progress, settled, settledHeadline: undefined, stopHeadline: undefined };
  await updateJob(db, jobId, { status, detail, summary }, now);
}

/** She asks the agent to choose again after it stopped for the night. Only reachable from her own screen. */
export async function resumeSettling(ctx: Ctx, jobId: string): Promise<void> {
  await ctx.db.tx(async (db) => {
    const now = ctx.clock.now();
    const link = await linkForJob(db, jobId);
    if (!link || link.kind !== 'friends') throw new FriendsError('not_found', 'That job was not found.');
    const job = await getJob(db, jobId);
    const memo = { ...(job.detail.memo ?? {}) };
    if (memo.stopped !== 'yes') return;
    delete memo.stopped;
    await db.query("UPDATE items SET status = 'done', resolution = 'You asked me to settle it again.', resolved_at = $3 WHERE job_id = $1 AND kind = 'decision' AND title = $2 AND status IN ('open', 'later')", [jobId, STOPPED_TITLE, ts(now)]);
    await updateJob(db, jobId, { detail: { ...job.detail, memo } }, now);
    await addLog(db, { jobId, at: now, step: 'student', title: 'You asked me to settle it again', note: 'I choose from the friends who say yes now.' });
    await refreshFriendsJob({ ...ctx, db }, jobId);
  });
}

/** The morning report for a plan with friends: where it stands, in one line. Then again each morning while the link is open. */
export async function summarizeFriends(ctx: Ctx, jobId: string): Promise<void> {
  const { db } = ctx;
  const link = await linkForJob(db, jobId);
  if (!link || link.kind !== 'friends') return;
  const job = await getJob(db, jobId);
  if (job.status === 'stopped' || job.status === 'taken_over') return;
  const now = ctx.clock.now();
  await updateJob(db, jobId, { detail: { ...job.detail, memo: { ...(job.detail.memo ?? {}), summed: 'yes' } } }, now);
  await refreshFriendsJob(ctx, jobId);
  const after = await getJob(db, jobId);
  const plan = await latestPlan(db, jobId);
  const steps = plan.steps.map((s, i) => (i === plan.steps.length - 1 && s.status !== 'dropped' ? { ...s, status: 'done' as const } : s));
  await saveStepProgress(db, jobId, { ...plan, steps });
  await addLog(db, { jobId, at: now, step: 'report', title: after.detail.memo?.planLine ? 'Told you the plan' : 'Told you where it stands', note: after.summary, data: { link: { kind: 'summary' } } });
  if ((await linkState(db, link, now)) === 'open') {
    const student = await getStudent(db, job.student_id);
    const wake = nextWake(new Date(now.getTime() + 2 * 60_000), student);
    await enqueue(db, { kind: 'link_event', runAt: new Date(wake.getTime() - 60_000), payload: { type: 'summary', jobId }, key: `link-summary:${jobId}:${wake.toISOString()}`, now });
  }
}

// ---------- the private fact: only to the chosen friend, only when the student says so ----------

async function conversationFor(db: Db, link: LinkRow, visitor: VisitorRow, now: Date): Promise<string> {
  if (visitor.conversation_id) return visitor.conversation_id;
  const id = newId('conv');
  await db.query('INSERT INTO conversations (id, job_id, counterpart_name, counterpart_address, inbound_address, office_hours, created_at) VALUES ($1, $2, $3, $4, $5, NULL, $6)', [
    id,
    link.job_id,
    visitor.first_name,
    `link:${visitor.id}`,
    `link-${visitor.id}@in.night-shift.example`,
    ts(now),
  ]);
  await db.query('UPDATE link_visitors SET conversation_id = $2 WHERE id = $1', [visitor.id, id]);
  return id;
}

/**
 * The student approves sending her private fact (her flight details) to the friend
 * who was chosen. It goes to that one person's page and to nobody else. The agent
 * can't call this for her: it is only reachable from her own screen.
 */
export async function sendPrivateFact(ctx: Ctx, jobId: string): Promise<SendResult> {
  return ctx.db.tx(async (db) => {
    const now = ctx.clock.now();
    const link = await linkForJob(db, jobId);
    const job = await getJob(db, jobId);
    const cfg = getPlaybook(job.playbook_id).link?.onlyForChosen;
    if (!link || link.kind !== 'friends' || !cfg) throw new FriendsError('not_found', 'There is nothing private to send for this job.');
    const memo = { ...(job.detail.memo ?? {}) };
    const visitorId = memo[pickKey(cfg.question)];
    const visitor = visitorId ? await db.one<VisitorRow>('SELECT * FROM link_visitors WHERE id = $1 AND link_id = $2', [visitorId, link.id]) : null;
    if (!visitor || visitor.status !== 'finished') throw new FriendsError('nobody', `Nobody has been chosen yet, so there is nobody to send your ${cfg.label} to.`);
    const student = await getStudent(db, job.student_id);
    const fact = (await getFacts(db, student.id)).find((f) => f.key === cfg.fact && f.sensitivity !== 'locked');
    if (!fact || !fact.value.trim()) throw new FriendsError('no_fact', `You have not saved your ${cfg.label} yet.`);
    const conversationId = await conversationFor(db, link, visitor, now);
    const body = `${cap(cfg.label)} from ${student.first_name}: ${fact.value}`;
    const result = await sendMessage({ ...ctx, db }, { conversationId, kind: 'student_reply', author: 'student', body, inReplyTo: null, approvedByStudent: true, key: `private:${jobId}:${visitor.id}:${cfg.fact}` });
    if (result.sent || result.duplicate) {
      memo[sharedKey(cfg.question)] = [...new Set([...sentTo(memo, cfg.question), visitor.id])].join(',');
      await updateJob(db, jobId, { detail: { ...job.detail, memo } }, now);
      if (result.sent) await addLog(db, { jobId, conversationId, at: now, step: 'student', title: `You sent ${visitor.first_name} your ${cfg.label}`, note: `Only ${visitor.first_name} can see them. I never send them on my own.`, data: { link: { kind: 'private_sent', visitorId: visitor.id, visitor: visitor.first_name } } });
    }
    return result;
  });
}

// ---------- what the screens show ----------

export type FriendsPageExtra = {
  /** The plan as the page may show it: first names of the chosen friends only. */
  plan: string | null;
  /** True when the plan was changed after it was first settled. The page says so, without a time. */
  changed: boolean;
  /** This visitor's own answers, which they may change. */
  questions: { id: string; text: string; options: { id: string; label: string }[]; answer: string | null }[];
};

/** What the public link page adds for a friends link. One visitor's own answers, and the plan line. Nothing private. */
export async function friendsPageExtra(db: Db, link: LinkRow, visitor: VisitorRow | null): Promise<FriendsPageExtra | null> {
  if (link.kind !== 'friends') return null;
  const job = await getJob(db, link.job_id);
  const answers = visitor ? await answersOf(db, visitor.id) : {};
  return {
    plan: job.detail.memo?.planLine ?? null,
    changed: !!job.detail.memo?.planChangedAt,
    questions: link.questions.map((q) => ({ id: q.id, text: q.text, options: q.options.map((o) => ({ id: o.id, label: o.label })), answer: answers[q.id] ?? null })),
  };
}

export type FriendsResultView = {
  jobId: string;
  playbookId: string;
  title: string;
  /** The plan in the student's words: "Rohan is meeting you at the airport on August 12." */
  plan: string | null;
  decide: boolean;
  needsYou: string | null;
  friends: { id: string; name: string; state: 'finished' | 'started' | 'blocked'; answers: string[]; chosenFor: string[] }[];
  changes: { at: string; reason: string }[];
  /** What stops being true the moment a friend drops out is never said: once sent, a person has the details. */
  privateFact: null | { label: string; saved: boolean; chosen: string | null; chosenHasThem: boolean; alsoHave: string[] };
  /** True when the agent stopped choosing after three changes in one night. She can ask it to choose again. */
  stopped: boolean;
  /** A message she can post back in the chat herself. Null until there is a plan. */
  postBack: string | null;
  /** Messages waiting for her own answer. `urgent` marks one she asked to be woken for; those come first. */
  saved: { id: string; name: string; asked: string; urgent: boolean }[];
  /** True when something that was settled is open again, and the link can still settle it. */
  open: boolean;
  link: { state: 'open' | 'off' | 'expired'; token: string; tapped: number };
};

export async function friendsResultView(db: Db, jobId: string, now: Date): Promise<FriendsResultView | null> {
  const link = await linkForJob(db, jobId);
  if (!link || link.kind !== 'friends') return null;
  const job = await getJob(db, jobId);
  const student = await getStudent(db, job.student_id);
  const playbook = getPlaybook(job.playbook_id);
  const visitors = await listVisitors(db, link.id);
  const memo = job.detail.memo ?? {};
  const questions = settleable(link);
  const nameOf = (id: string | undefined) => visitors.find((v) => v.id === id)?.first_name ?? null;
  const vars = { firstName: student.first_name, day: memo.day ?? '' };
  const friends: FriendsResultView['friends'] = [];
  for (const v of visitors) {
    const a = v.status === 'finished' ? await answersOf(db, v.id) : {};
    friends.push({
      id: v.id,
      name: v.first_name,
      state: v.status,
      answers: link.questions.map((q) => q.options.find((o) => o.id === a[q.id])).filter((o): o is NonNullable<typeof o> => !!o).map((o) => o.shown ?? o.label),
      chosenFor: questions.filter((q) => memo[pickKey(q.id)] === v.id).map((q) => q.short ?? q.topic),
    });
  }
  const yourPlan = questions
    .filter((q) => memo[pickKey(q.id)])
    .map((q) => fill(q.settledYou ?? q.settled ?? '', { ...vars, name: nameOf(memo[pickKey(q.id)]) ?? 'A friend' }))
    .join(' ');
  const versions = await db.query<{ version: number; reason: string; created_at: Date }>('SELECT version, reason, created_at FROM plan_versions WHERE job_id = $1 AND version > 1 ORDER BY version', [jobId]);
  const main = questions[0];
  const mainName = main ? nameOf(memo[pickKey(main.id)]) : null;
  const cfg = playbook.link?.onlyForChosen;
  const fact = cfg ? (await getFacts(db, student.id)).find((f) => f.key === cfg.fact && f.sensitivity !== 'locked') : undefined;
  const urgentIds = new Set((await wakeItems(db, jobId)).map((i) => i.about_message_id));
  // What she can post back herself: the plan, in her own voice. Only once the main thing is settled and nothing is waiting for her.
  const postBack = mainName && !memo.attention
    ? `Sorted, thank you all! ${questions
        .filter((q) => memo[pickKey(q.id)])
        .map((q) => fill(q.settled ?? '', { firstName: 'me', day: memo.day ?? '', name: nameOf(memo[pickKey(q.id)]) ?? 'A friend' }).replace(/\bme can\b/, 'I can'))
        .join(' ')}`
    : null;
  return {
    jobId,
    playbookId: playbook.id,
    title: playbook.shortTitle ?? playbook.name,
    plan: yourPlan || null,
    decide: memo.decide !== 'no',
    needsYou: memo.attention ?? null,
    stopped: memo.stopped === 'yes',
    friends,
    changes: versions.map((v) => ({ at: formatTime(new Date(v.created_at), student.home_tz), reason: v.reason })),
    privateFact: cfg
      ? {
          label: cfg.label,
          saved: !!fact?.value.trim(),
          chosen: nameOf(memo[pickKey(cfg.question)]),
          chosenHasThem: !!memo[pickKey(cfg.question)] && sentTo(memo, cfg.question).includes(memo[pickKey(cfg.question)]),
          alsoHave: sentTo(memo, cfg.question)
            .filter((id) => id !== memo[pickKey(cfg.question)])
            .map((id) => nameOf(id))
            .filter((n): n is string => !!n),
        }
      : null,
    postBack,
    saved: (await openQuestions(db, link.id))
      .map((q) => ({ id: q.id, name: q.first_name, asked: q.asked, urgent: urgentIds.has(q.message_id) }))
      .sort((x, y) => Number(y.urgent) - Number(x.urgent)),
    open: questions.some((q) => !!memo[lostKey(q.id)]),
    link: { state: await linkState(db, link, now), token: link.token, tapped: visitors.length },
  };
}

export type FriendsSetupView = {
  playbookId: string;
  name: string;
  existing: null | { jobId: string; token: string; state: 'open' | 'off' | 'expired'; shareText: string; summary: string; tapped: number; openUntil: string; deleteAfterDays: number; note: string | null };
  defaultGoal: string;
  /** Facts she may let the assistant tell friends who ask. Ones she has not saved yet can be typed here. */
  shareable: { key: string; label: string; value: string }[];
  privateFact: null | { key: string; label: string; value: string };
  questions: string[];
};

export async function friendsSetupView(db: Db, studentId: string, playbookId: string, now: Date, goal = ''): Promise<FriendsSetupView | null> {
  const playbook = getPlaybook(playbookId);
  const cfg = playbook.link;
  if (playbook.channel !== 'link' || !cfg || playbook.id === 'roommates') return null;
  const student = await getStudent(db, studentId);
  const facts = await getFacts(db, studentId);
  const link = await activeFriendsLink(db, studentId, playbookId);
  let existing: FriendsSetupView['existing'] = null;
  if (link) {
    const job = await getJob(db, link.job_id);
    const vars = { firstName: student.first_name, day: job.detail.memo?.day ?? '' };
    const until = new Date(link.expires_at);
    existing = {
      jobId: job.id,
      token: link.token,
      state: await linkState(db, link, now),
      shareText: fill(cfg.shareText, vars),
      summary: job.summary,
      tapped: (await listVisitors(db, link.id)).length,
      openUntil: `${formatLongDay(until, student.home_tz)}, ${formatTime(until, student.home_tz)} your time`,
      deleteAfterDays: link.delete_after_days,
      note: job.detail.memo?.dayNote ?? null,
    };
  }
  const value = (key: string) => facts.find((f) => f.key === key && f.sensitivity === 'normal')?.value ?? '';
  const lands = student.subject_pronoun === 'they' ? 'land' : 'lands';
  // The questions as they will be asked. The day comes from what she has typed so far, if she named one.
  const day = dayFromGoal(goal);
  const preview = { firstName: student.first_name, subject: student.subject_pronoun, possessive: student.possessive_pronoun, day: day ? `on ${day}` : `when ${student.subject_pronoun} ${lands}` };
  return {
    playbookId,
    name: playbook.name,
    existing,
    defaultGoal: '',
    shareable: playbook.defaults.mayShare.map((key) => ({ key, label: facts.find((f) => f.key === key)?.label ?? cap(key.replace(/_/g, ' ')), value: value(key) })),
    privateFact: cfg.onlyForChosen ? { key: cfg.onlyForChosen.fact, label: cap(cfg.onlyForChosen.label), value: value(cfg.onlyForChosen.fact) } : null,
    questions: cfg.questions.map((q) => fill(q.text, preview)),
  };
}
