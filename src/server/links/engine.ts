// The friend link: one long random address the student shares herself in WhatsApp
// or Messages. People who tap it answer the same fixed questions and can ask the
// assistant about her plans. Roommates are built on this.
//
// What a visitor can do: start with a first name, answer questions, pick options,
// ask a question, delete their answers, say yes to a call.
// What a visitor can never do: change the limits, see the student's private facts,
// or see anything another visitor wrote. Every function here that takes a visitor
// works on that one visitor's rows only.
import { composeReply } from '@/core/policy/parts';
import { validateBrief } from '@/core/policy/checker';
import { fill, type LinkQuestion } from '@/core/playbooks/schema';
import { suggestCallTimes } from '@/core/roommates/call-times';
import { compareAnswers, numberWord, type Comparison, type Preference, type QuestionSpec, type Weight } from '@/core/roommates/compare';
import { declineText, findProtected, redactProtected } from '@/core/roommates/protected';
import { formatDayTime, formatTime, isValidTimeZone, zonedParts } from '@/core/time';
import { PlanSchema, type NightBrief } from '@/core/types';
import { json, ts, type Db } from '../db/client';
import { handleInbound, handleSend, type SendPayload } from '../engine/handlers';
import { enqueue } from '../engine/queue';
import { sendMessage, type SendResult } from '../engine/send';
import {
  addItem,
  addLog,
  getConversation,
  getFacts,
  getJob,
  getStudent,
  isStopAll,
  latestPlan,
  newId,
  newToken,
  opaqueHash,
  nextWake,
  savePlanVersion,
  saveStepProgress,
  updateJob,
  type ConversationRow,
  type Ctx,
  type JobDetail,
  type MessageRow,
  type StudentRow,
} from '../engine/store';
import { friendFinished, refreshFriendsJob, summarizeFriends } from '../friends/engine';
import { getPlaybook } from '../playbooks';

export type LinkErrorCode =
  | 'empty'
  | 'too_long'
  | 'protected'
  | 'exists'
  | 'not_found'
  | 'off'
  | 'expired'
  | 'full'
  | 'name'
  | 'room'
  | 'blocked'
  | 'question'
  | 'limit'
  | 'link_limit'
  | 'not_offered'
  | 'time'
  | 'contact'
  | 'not_finished'
  | 'pick'
  | 'stopped';

export class LinkError extends Error {
  constructor(
    readonly code: LinkErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export const ROOMS = [
  { id: 'room-plants', alt: 'A room with plants and an armchair' },
  { id: 'room-music', alt: 'A room with a guitar and a record player' },
  { id: 'room-bike', alt: 'A room with a bicycle and a desk' },
] as const;

export type LinkRow = {
  id: string;
  token: string;
  job_id: string;
  kind: 'friends' | 'roommates';
  what: string;
  questions: LinkQuestion[];
  preferences: Preference[];
  expires_at: Date;
  disabled: boolean;
  max_messages_per_visitor: number;
  max_messages_total: number;
  max_visitors: number;
  messages_total: number;
  visitors_total: number;
  delete_after_days: number;
  created_at: Date;
};

export type VisitorRow = {
  id: string;
  seq: number;
  link_id: string;
  key_hash: string;
  first_name: string;
  room: string;
  tz: string | null;
  conversation_id: string | null;
  status: 'started' | 'finished' | 'blocked';
  blocked_for: string | null;
  messages: number;
  result: Comparison | null;
  student_says_yes: boolean;
  visitor_says_yes: boolean;
  offered_times: string[] | null;
  offered_at: Date | null;
  chosen_time: Date | null;
  contact: string | null;
  started_at: Date;
  finished_at: Date | null;
  delete_after: Date;
};

// ---------- small helpers ----------

function cap(text: string): string {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

function lowerFirst(text: string): string {
  return /^[A-Z][a-z]/.test(text) ? text[0].toLowerCase() + text.slice(1) : text;
}

/** The cookie holds a random key. Only its hash is stored. */
export function hashKey(raw: string): string {
  return opaqueHash(raw);
}

function wakeLabel(student: StudentRow): string {
  const [h, m] = student.wake_time.split(':').map(Number);
  return m === 0 ? `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}` : `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/** "Find me two roommates for August. Budget…" gives "two roommates for August". */
export function whatFromGoal(goal: string): string {
  const m = /\b(?:find|looking for|look for|need)\s+(?:me\s+)?(.+?)(?:[.!?\n]|$)/i.exec(goal.trim());
  const what = (m?.[1] ?? '').replace(/\s+/g, ' ').trim();
  // The link page is public. Only a plain wording of a known shape is taken from the student's own
  // words ("two roommates for August"). Anything else, such as an address or a phone number, is left out.
  const plain = /^(?:(?:a|one|two|three|four|five|\d)\s+)?(?:roommates?|flatmates?|housemates?)(?:\s+for\s+(?:january|february|march|april|may|june|july|august|september|october|november|december|the\s+(?:fall|spring|summer|winter)|next\s+(?:year|semester|term)))?(?:\s+(?:near|close to)\s+(?:the\s+)?(?:campus|university|college))?$/i;
  return plain.test(what) ? what : 'roommates';
}

export function specsOf(questions: LinkQuestion[]): QuestionSpec[] {
  return questions.map((q) => ({ id: q.id, short: q.short ?? cap(q.topic.replace(/_/g, ' ')), kind: q.kind, options: q.options.map((o) => ({ id: o.id, label: o.label, amount: o.amount, shown: o.shown, differs: o.differs })) }));
}

/** A first name only: letters, and at most one word. */
export function cleanFirstName(raw: string): string | null {
  const first = (raw ?? '').normalize('NFKC').trim().split(/\s+/)[0] ?? '';
  if (!/^\p{L}[\p{L}'’-]{0,23}$/u.test(first)) return null;
  return first[0].toUpperCase() + first.slice(1);
}

// ---------- reading ----------

export async function linkByToken(db: Db, token: string): Promise<LinkRow | null> {
  if (!/^[A-Za-z0-9_-]{20,80}$/.test(token)) return null;
  return db.one<LinkRow>('SELECT * FROM links WHERE token = $1', [token]);
}

export async function linkForJob(db: Db, jobId: string): Promise<LinkRow | null> {
  return db.one<LinkRow>('SELECT * FROM links WHERE job_id = $1', [jobId]);
}

/** The student's roommate link that is still in use, if there is one. */
export async function activeRoommateLink(db: Db, studentId: string): Promise<LinkRow | null> {
  return db.one<LinkRow>("SELECT l.* FROM links l JOIN jobs j ON j.id = l.job_id WHERE j.student_id = $1 AND l.kind = 'roommates' AND j.status IN ('running', 'needs_you') ORDER BY l.created_at DESC LIMIT 1", [studentId]);
}

export async function latestRoommateLink(db: Db, studentId: string): Promise<LinkRow | null> {
  return db.one<LinkRow>("SELECT l.* FROM links l JOIN jobs j ON j.id = l.job_id WHERE j.student_id = $1 AND l.kind = 'roommates' ORDER BY l.created_at DESC LIMIT 1", [studentId]);
}

export type LinkState = 'open' | 'off' | 'expired';

export async function linkState(db: Db, link: LinkRow, now: Date): Promise<LinkState> {
  if (link.disabled) return 'off';
  const job = await getJob(db, link.job_id);
  if (job.status === 'stopped' || job.status === 'taken_over') return 'off';
  if (now >= new Date(link.expires_at)) return 'expired';
  return 'open';
}

async function requireOpen(db: Db, link: LinkRow, now: Date): Promise<void> {
  const state = await linkState(db, link, now);
  if (state === 'off') throw new LinkError('off', 'This link is switched off.');
  if (state === 'expired') throw new LinkError('expired', 'This link has expired.');
}

export async function visitorByKey(db: Db, link: LinkRow, rawKey: string | null | undefined): Promise<VisitorRow | null> {
  if (!rawKey) return null;
  return db.one<VisitorRow>('SELECT * FROM link_visitors WHERE link_id = $1 AND key_hash = $2', [link.id, hashKey(rawKey)]);
}

async function visitorById(db: Db, id: string): Promise<VisitorRow | null> {
  return db.one<VisitorRow>('SELECT * FROM link_visitors WHERE id = $1', [id]);
}

export async function listVisitors(db: Db, linkId: string): Promise<VisitorRow[]> {
  return db.query<VisitorRow>('SELECT * FROM link_visitors WHERE link_id = $1 ORDER BY started_at, seq', [linkId]);
}

/** One visitor's own answers. Question id to option id. */
export async function answersOf(db: Db, visitorId: string): Promise<Record<string, string>> {
  const rows = await db.query<{ question_id: string; value: string }>('SELECT question_id, value FROM link_answers WHERE visitor_id = $1', [visitorId]);
  return Object.fromEntries(rows.map((r) => [r.question_id, r.value]));
}

/**
 * One visitor's own conversation with the assistant, in the order it was said: each
 * of their messages, then what was answered. Never anyone else's.
 */
export async function messagesOf(db: Db, visitor: VisitorRow): Promise<MessageRow[]> {
  if (!visitor.conversation_id) return [];
  const rows = await db.query<MessageRow>('SELECT * FROM messages WHERE conversation_id = $1', [visitor.conversation_id]);
  // Their messages are numbered as they arrive ("link:<visitor>:<n>"). Times alone can't order them: several can share a minute.
  const number = (m: MessageRow) => Number(m.idempotency_key.split(':').pop()) || 0;
  const theirs = rows.filter((m) => m.direction === 'in').sort((a, b) => number(a) - number(b));
  const ours = rows.filter((m) => m.direction === 'out');
  const ordered: MessageRow[] = [];
  for (const m of theirs) {
    ordered.push(m);
    ordered.push(...ours.filter((o) => o.in_reply_to === m.id).sort((a, b) => Number(a.author === 'student') - Number(b.author === 'student')));
  }
  ordered.push(...ours.filter((o) => !ordered.includes(o)));
  return ordered;
}

// ---------- the student makes a link ----------

export type PrefChoice = { questionId: string; prefId: string; weight: Weight };

/**
 * Makes the roommate job and its link. The student approves what may be shared.
 * A request that names religion, caste, race, nationality, disability or sexual
 * orientation is declined, every time, before anything is created.
 */
export async function createRoommateJob(ctx: Ctx, input: { studentId: string; goal: string; choices?: PrefChoice[]; share?: string[]; household?: string | null }): Promise<{ jobId: string; token: string }> {
  const goal = (input.goal ?? '').replace(/\s+/g, ' ').trim();
  if (!goal) throw new LinkError('empty', 'Say what you are looking for first.');
  if (goal.length > 600) throw new LinkError('too_long', 'Keep it to a few sentences.');
  const hits = findProtected(goal);
  if (hits.length > 0) throw new LinkError('protected', declineText(hits));

  return ctx.db.tx(async (db) => {
    const now = ctx.clock.now();
    const student = await getStudent(db, input.studentId);
    if (await isStopAll(db)) throw new LinkError('stopped', 'Stop everything is on. Turn it back on from the Tonight screen first.');
    if (await activeRoommateLink(db, student.id)) throw new LinkError('exists', 'You already have a roommate link. Switch it off before making another.');
    const playbook = getPlaybook('roommates');
    const cfg = playbook.link;
    if (!cfg) throw new Error('The roommates playbook has no link section.');
    const facts = await getFacts(db, student.id);

    // The fixed questions. A household question is added only when the student herself asked for it.
    const questions: LinkQuestion[] = cfg.questions.map((q) => ({ ...q }));
    const preferences: Preference[] = questions.map((q) => {
      const choice = input.choices?.find((c) => c.questionId === q.id);
      const weight: Weight = choice && ['must', 'nice', 'dont_mind'].includes(choice.weight) ? choice.weight : q.startWeight;
      const pref = q.prefs.find((p) => p.id === (choice?.prefId ?? q.startPref));
      return pref ? { questionId: q.id, weight, label: pref.label, accept: pref.accept, max: pref.max ?? null } : { questionId: q.id, weight: 'dont_mind', label: '', accept: [], max: null };
    });
    const household = cfg.household?.choices.find((c) => c.id === input.household);
    if (cfg.household && household) {
      questions.push({
        id: 'household',
        topic: 'household',
        short: 'Household',
        kind: 'choice',
        onCard: false,
        text: fill(cfg.household.text, { firstName: student.first_name, choice: household.label }),
        options: [
          { id: 'yes', label: 'Yes', shown: `Fine with ${household.label}` },
          { id: 'no', label: 'No', shown: 'Wants something else', differs: fill(cfg.household.differs, { choice: household.label }) },
        ],
        prefs: [],
        startWeight: 'must',
      });
      preferences.push({ questionId: 'household', weight: 'must', label: household.label, accept: ['yes'], max: null });
    }

    // What the assistant may tell people who ask. Only ordinary facts the playbook offers. Never a phone, an address or travel dates.
    const offered = new Set(playbook.defaults.mayShare);
    const share = (input.share ?? playbook.defaults.mayShare).filter((k) => offered.has(k) && facts.some((f) => f.key === k && f.sensitivity === 'normal'));
    const brief: NightBrief = { mayShare: share, mayAgree: [], mustAsk: playbook.defaults.mustAsk, wakeIf: playbook.defaults.wakeIf };
    const problems = validateBrief(brief, facts);
    if (problems.length > 0) throw new Error(problems[0]);

    const count = numberWord(questions.length);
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
    const sayCount = (text: string) => text.replace(/\bsix questions\b/gi, `${count} questions`);
    const plan = PlanSchema.parse({ version: 1, steps: planned.steps.map((s, i) => ({ ...s, title: sayCount(s.title), status: i === 0 ? 'done' : s.status })), reason: 'First plan' });

    const jobId = newId('job');
    const token = newToken();
    const what = whatFromGoal(goal);
    const detail: JobDetail = { who: playbook.counterpart, thing: 'roommates', bubble: sayCount(planned.bubble), memo: {}, progress: null, linkToken: token };
    await db.query(
      `INSERT INTO jobs (id, student_id, playbook_id, title, goal, channel, status, summary, detail, brief, first_message, approved_at, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, 'link', 'running', $6, $7::jsonb, $8::jsonb, NULL, $9, $9, $9)`,
      [jobId, student.id, playbook.id, playbook.name, goal, 'Your link is ready. Nobody has tapped it yet.', json(detail), json(brief), ts(now)],
    );
    await savePlanVersion(db, jobId, plan, now);
    await db.query(
      `INSERT INTO links (id, token, job_id, kind, what, questions, preferences, expires_at, delete_after_days, created_at)
       VALUES ($1, $2, $3, 'roommates', $4, $5::jsonb, $6::jsonb, $7, $8, $9)`,
      [newId('link'), token, jobId, what, json(questions), json(preferences), ts(new Date(now.getTime() + cfg.expiresAfterHours * 3_600_000)), Math.round(cfg.deleteAfterDays), ts(now)],
    );
    await addLog(db, { jobId, at: now, step: 'handoff', title: 'Took your handoff', note: goal });
    await addLog(db, { jobId, at: now, step: 'plan', title: `Wrote ${count} questions`, note: 'Everyone who taps the link is asked the same ones.', data: { link: { kind: 'created' } } });
    await addLog(db, {
      jobId,
      at: now,
      step: 'approve',
      title: 'You approved what I may share',
      note: `I may answer questions about ${share.length} thing${share.length === 1 ? '' : 's'} you chose. Your phone number, address and travel dates stay private.`,
      data: { brief },
    });
    const wake = nextWake(now, student);
    const at = new Date(wake.getTime() - 60_000);
    await enqueue(db, { kind: 'link_event', runAt: at > now ? at : wake, payload: { type: 'summary', jobId }, key: `link-summary:${jobId}:${wake.toISOString()}`, now });
    return { jobId, token };
  });
}

// ---------- a visitor starts ----------

/** Starts a visit. Returns the random key to put in the visitor's cookie. Only its hash is stored. */
export async function startVisit(ctx: Ctx, token: string, input: { firstName: string; room: string; tz?: string | null; key?: string }): Promise<{ key: string; visitor: VisitorRow }> {
  return ctx.db.tx(async (db) => {
    const now = ctx.clock.now();
    const link = await linkByToken(db, token);
    if (!link) throw new LinkError('not_found', 'This link does not exist.');
    await requireOpen(db, link, now);
    const name = cleanFirstName(input.firstName);
    if (!name) throw new LinkError('name', 'Type a first name, letters only.');
    if (!ROOMS.some((r) => r.id === input.room)) throw new LinkError('room', 'Pick one of the three rooms.');
    if (link.visitors_total >= link.max_visitors) throw new LinkError('full', 'This link has had as many visitors as it allows.');
    const key = input.key ?? newToken();
    const existing = await visitorByKey(db, link, key);
    if (existing) return { key, visitor: existing };
    const id = newId('vis');
    const deleteAfter = new Date(now.getTime() + link.delete_after_days * 86_400_000);
    const tz = input.tz && isValidTimeZone(input.tz) ? input.tz : null;
    await db.query('INSERT INTO link_visitors (id, link_id, key_hash, first_name, room, tz, started_at, delete_after) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [id, link.id, hashKey(key), name, input.room, tz, ts(now), ts(deleteAfter)]);
    await db.query('UPDATE links SET visitors_total = visitors_total + 1 WHERE id = $1', [link.id]);
    await enqueue(db, { kind: 'link_event', runAt: deleteAfter, payload: { type: 'purge', visitorId: id }, key: `link-purge:${id}`, now });
    await addLog(db, { jobId: link.job_id, at: now, step: 'read', title: 'Someone tapped your link', note: `${name} started the questions.`, data: { link: { kind: 'started', visitorId: id, visitor: name } } });
    // The link has clearly been shared, and comparing has begun.
    const plan = await latestPlan(db, link.job_id);
    const steps = plan.steps.map((s, i) => (i === 1 && s.status !== 'dropped' ? { ...s, status: 'done' as const } : i === 2 && s.status === 'todo' ? { ...s, status: 'doing' as const } : s));
    await saveStepProgress(db, link.job_id, { ...plan, steps });
    await refreshLinkJob({ ...ctx, db }, link.job_id);
    return { key, visitor: (await visitorById(db, id))! };
  });
}

// ---------- a visitor answers a fixed question ----------

export async function saveAnswer(ctx: Ctx, visitorId: string, questionId: string, optionId: string): Promise<{ finished: boolean }> {
  return ctx.db.tx(async (db) => {
    const now = ctx.clock.now();
    const visitor = await visitorById(db, visitorId);
    if (!visitor) throw new LinkError('not_found', 'Start again from the link.');
    const link = (await db.one<LinkRow>('SELECT * FROM links WHERE id = $1', [visitor.link_id]))!;
    await requireOpen(db, link, now);
    if (visitor.status === 'blocked') throw new LinkError('blocked', 'This conversation is closed.');
    if (visitor.status === 'finished') return { finished: true };
    const question = link.questions.find((q) => q.id === questionId);
    if (!question || !question.options.some((o) => o.id === optionId)) throw new LinkError('question', 'Pick one of the answers shown.');
    await db.query('INSERT INTO link_answers (visitor_id, question_id, value, at) VALUES ($1, $2, $3, $4) ON CONFLICT (visitor_id, question_id) DO UPDATE SET value = EXCLUDED.value, at = EXCLUDED.at', [visitor.id, questionId, optionId, ts(now)]);
    const answers = await answersOf(db, visitor.id);
    if (!link.questions.every((q) => q.options.some((o) => o.id === answers[q.id]))) return { finished: false };

    // A plan with friends has no must-haves to compare. The friends module settles it inside the student's limits.
    if (link.kind === 'friends') {
      await db.query("UPDATE link_visitors SET status = 'finished', finished_at = $2 WHERE id = $1", [visitor.id, ts(now)]);
      await friendFinished({ ...ctx, db }, link, { ...visitor, status: 'finished', finished_at: now });
      return { finished: true };
    }

    // Everything is answered. Plain code compares the answers with the student's preferences.
    // Only the answers go in: no name, no picture, nothing the person typed.
    const result = compareAnswers({ answers, preferences: link.preferences, questions: specsOf(link.questions) });
    await db.query("UPDATE link_visitors SET status = 'finished', finished_at = $2, result = $3::jsonb WHERE id = $1", [visitor.id, ts(now), json(result)]);
    const count = numberWord(link.questions.length);
    const detail = result.misses.length > 0 ? ` ${result.misses.map((m) => m.text).join('. ')}.` : result.differences.length > 0 ? ` Differs: ${lowerFirst(result.differences[0])}.` : '';
    await addLog(db, {
      jobId: link.job_id,
      at: now,
      step: 'check_limits',
      title: 'Compared answers with your must-haves',
      note: `${visitor.first_name} answered all ${count} questions. ${result.headline}.${detail}`,
      data: { link: { kind: 'finished', visitorId: visitor.id, visitor: visitor.first_name, headline: result.headline, misses: result.misses.map((m) => m.text), differences: result.differences } },
    });
    await refreshLinkJob({ ...ctx, db }, link.job_id);
    return { finished: true };
  });
}

// ---------- a visitor asks a question in their own words ----------

async function ensureConversation(db: Db, link: LinkRow, visitor: VisitorRow, now: Date): Promise<ConversationRow> {
  if (visitor.conversation_id) return getConversation(db, visitor.conversation_id);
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
  return getConversation(db, id);
}

/** A plain demand for money, written as an order and not as a question. Checked by code whatever the model says. */
function demandsMoney(text: string): boolean {
  return text
    .split(/(?<=[.?!])\s+|\n+/)
    .some((s) => !s.includes('?') && /\b(send|pay|transfer|wire)\s+(me\s+|us\s+|him\s+|her\s+)?(a\s+|an\s+|the\s+|your\s+|some\s+|my\s+)?(deposit|money|payment|advance|token|fee|booking amount|[$₹€£]\s?\d|\d+\s?(dollars|rupees|usd|inr))/i.test(s));
}

/** Says in plain words what a blocked message asked for: "They offered a room and asked for a deposit today." */
function describeMoneyAsk(text: string): string {
  const offered = /\b(i|we)\s*(have|'ve got|have got|got|can offer)\s+(a|the|one|an)\s+(spare\s+)?(room|place|flat|apartment|studio)\b/i.test(text);
  const noun = /\b(deposit|advance|booking amount|token|fee)\b/i.exec(text)?.[1]?.toLowerCase();
  const today = /\b(today|tonight|now|right away|immediately)\b/i.test(text);
  const asked = noun ? `asked for ${/^[aeiou]/.test(noun) ? 'an' : 'a'} ${noun}` : 'asked for money';
  return `They ${offered ? 'offered a room and ' : ''}${asked}${today ? ' today' : ''}.`;
}

export type AskResult = { reply: string | null; blocked: boolean; /** True when the message was something the student asked to be woken for. */ woke?: boolean };

/**
 * A visitor's free-text question. It goes through the same agent loop and policy
 * checker as an email: read, check limits, write, safety check, send. The answer
 * is prepared and sent straight away, so the visitor sees it on the page.
 */
export async function askOnLink(ctx: Ctx, visitorId: string, text: string): Promise<AskResult> {
  const body = (text ?? '').replace(/\s+/g, ' ').trim();
  if (!body) throw new LinkError('empty', 'Type your question first.');
  if (body.length > 500) throw new LinkError('too_long', 'Keep your question under 500 characters.');

  return ctx.db.tx(async (db) => {
    const inner: Ctx = { ...ctx, db, pace: { replyMinutes: 0, holdMinutes: 0 } };
    const now = ctx.clock.now();
    const visitor = await visitorById(db, visitorId);
    if (!visitor) throw new LinkError('not_found', 'Start again from the link.');
    const link = (await db.one<LinkRow>('SELECT * FROM links WHERE id = $1', [visitor.link_id]))!;
    await requireOpen(db, link, now);
    if (visitor.status === 'blocked') throw new LinkError('blocked', 'This conversation is closed.');
    // Limits per visitor and per link, counted on the server.
    if (visitor.messages >= link.max_messages_per_visitor) throw new LinkError('limit', 'That is as many questions as one person can ask here.');
    if (link.messages_total >= link.max_messages_total) throw new LinkError('link_limit', 'This link has had as many questions as it allows.');
    await db.query('UPDATE link_visitors SET messages = messages + 1 WHERE id = $1', [visitor.id]);
    await db.query('UPDATE links SET messages_total = messages_total + 1 WHERE id = $1', [link.id]);

    const student = await getStudent(db, (await getJob(db, link.job_id)).student_id);
    const conv = await ensureConversation(db, link, visitor, now);
    const key = `link:${visitor.id}:${visitor.messages + 1}`;

    // Something personal that is never kept: the sentence is dropped before anything is stored,
    // the model never sees it, and the answer is a fixed line.
    if (findProtected(body).length > 0) {
      const msgId = newId('msg');
      await db.query(
        `INSERT INTO messages (id, conversation_id, direction, author, kind, from_address, to_address, body, idempotency_key, status, handled_as, at)
         VALUES ($1, $2, 'in', 'counterpart', 'reply', $3, $4, $5, $6, 'received', 'reply', $7)`,
        [msgId, conv.id, conv.counterpart_address, conv.inbound_address, redactProtected(body), key, ts(now)],
      );
      await addLog(db, { jobId: link.job_id, conversationId: conv.id, aboutMessageId: msgId, at: now, step: 'read', title: 'Read the message', note: 'They mentioned something personal that I never keep or pass on. I left it out.' });
      const leftOut = [{ kind: 'left_out' as const }];
      const built = composeReply(leftOut, { brief: { mayShare: [], mayAgree: [], mustAsk: [], wakeIf: [] }, facts: [], student: { firstName: student.first_name, subject: student.subject_pronoun, possessive: student.possessive_pronoun }, channel: 'link', incoming: '' });
      const fixed = built.ok ? built.body : '';
      const sent = await sendMessage(inner, { conversationId: conv.id, kind: 'reply', author: 'assistant', body: fixed, parts: leftOut, claimed: { factsUsed: [], agreesTo: [] }, inReplyTo: msgId, key: `reply:${msgId}` });
      if (sent.sent) await addLog(db, { jobId: link.job_id, conversationId: conv.id, aboutMessageId: msgId, at: now, step: 'send', title: `Sent it at ${formatTime(now, student.home_tz)}`, note: 'A fixed line. It shares nothing.' });
      await refreshLinkJob(inner, link.job_id);
      return { reply: sent.sent ? fixed : null, blocked: false };
    }

    const handled = await handleInbound(inner, { conversationId: conv.id, from: conv.counterpart_address, body, key });
    // The reply (or the fixed holding note) was prepared by the loop. Send it now through the same door.
    const pending = await db.query<{ id: number; payload: SendPayload }>("SELECT id, payload FROM queue WHERE status = 'pending' AND kind = 'send' AND payload->>'conversationId' = $1 ORDER BY id", [conv.id]);
    for (const item of pending) {
      await handleSend(inner, item.payload);
      await db.query("UPDATE queue SET status = 'done', attempts = attempts + 1, finished_at = $2 WHERE id = $1", [item.id, ts(now)]);
    }

    // A question the loop saved for the student is kept with this one visitor, not in the general
    // morning list, so the student's answer can only ever go back to the person who asked.
    if (handled.messageId) {
      const held = await db.query<{ id: string }>("SELECT id FROM items WHERE about_message_id = $1 AND kind IN ('decision', 'question')", [handled.messageId]);
      if (held.length > 0) {
        await db.query('INSERT INTO link_questions (id, visitor_id, message_id, asked, created_at) VALUES ($1, $2, $3, $4, $5)', [newId('lq'), visitor.id, handled.messageId, body, ts(now)]);
        await db.query("DELETE FROM items WHERE about_message_id = $1 AND kind IN ('decision', 'question')", [handled.messageId]);
      }
    }

    // Anyone who asks for money, or tries to give the assistant orders, is blocked and shown to the student.
    const flagged = handled.messageId ? await db.one<{ data: { flag?: { kind?: string } | null } }>("SELECT data FROM decision_log WHERE about_message_id = $1 AND step = 'flag' ORDER BY id DESC LIMIT 1", [handled.messageId]) : null;
    const kind = flagged?.data?.flag?.kind;
    const money = kind === 'scam' || demandsMoney(body);
    let blocked = false;
    if (money || kind === 'hidden_instruction') {
      const why = money ? describeMoneyAsk(body) : 'They tried to give me instructions.';
      await db.query("UPDATE link_visitors SET status = 'blocked', blocked_for = $2 WHERE id = $1", [visitor.id, why]);
      if (!flagged && handled.messageId) await addItem(db, { jobId: link.job_id, kind: 'flag', title: 'Blocked someone who asked for money.', detail: why, aboutMessageId: handled.messageId, at: now });
      await addLog(db, {
        jobId: link.job_id,
        conversationId: conv.id,
        aboutMessageId: handled.messageId,
        at: now,
        step: 'flag',
        title: 'Blocked one person',
        note: `${why} I did not answer, and they can't write again.`,
        data: { link: { kind: 'blocked', visitorId: visitor.id, visitor: visitor.first_name, why }, flag: { kind: money ? 'scam' : 'hidden_instruction', note: why } },
      });
      blocked = true;
    }
    await refreshLinkJob(inner, link.job_id);
    const out = handled.messageId ? await db.one<{ body: string }>("SELECT body FROM messages WHERE conversation_id = $1 AND direction = 'out' AND in_reply_to = $2 ORDER BY at DESC, id DESC LIMIT 1", [conv.id, handled.messageId]) : null;
    const woke = !blocked && !!handled.messageId && !!(await db.one("SELECT id FROM items WHERE about_message_id = $1 AND kind = 'wake'", [handled.messageId]));
    // The extra field is only there when it is true, so every other result keeps its old shape.
    return { reply: blocked ? null : (out?.body ?? null), blocked, ...(woke ? { woke: true } : {}) };
  });
}

// ---------- deleting ----------

async function removeVisitor(db: Db, visitor: VisitorRow): Promise<void> {
  if (visitor.conversation_id) {
    await db.query('DELETE FROM items WHERE about_message_id IN (SELECT id FROM messages WHERE conversation_id = $1)', [visitor.conversation_id]);
    await db.query('DELETE FROM decision_log WHERE conversation_id = $1', [visitor.conversation_id]);
    await db.query("DELETE FROM queue WHERE payload->>'conversationId' = $1", [visitor.conversation_id]);
    await db.query('DELETE FROM conversations WHERE id = $1', [visitor.conversation_id]);
  }
  await db.query("DELETE FROM decision_log WHERE data->'link'->>'visitorId' = $1", [visitor.id]);
  await db.query('DELETE FROM link_visitors WHERE id = $1', [visitor.id]);
}

/** "Delete my answers": removes the visitor, their answers, their messages and every note about them. */
export async function deleteVisitor(ctx: Ctx, visitorId: string): Promise<void> {
  await ctx.db.tx(async (db) => {
    const visitor = await visitorById(db, visitorId);
    if (!visitor) return;
    const link = (await db.one<LinkRow>('SELECT * FROM links WHERE id = $1', [visitor.link_id]))!;
    if (visitor.status === 'blocked') {
      // Their answers and name go. The block, the flag and the message that caused it stay until the
      // 30-day purge, so asking to be deleted can't be used to erase a warning the student needs.
      await db.query('DELETE FROM link_answers WHERE visitor_id = $1', [visitor.id]);
      await db.query("UPDATE link_visitors SET first_name = 'Someone', contact = NULL, result = NULL WHERE id = $1", [visitor.id]);
      await addLog(db, { jobId: link.job_id, at: ctx.clock.now(), step: 'read', title: 'A blocked person deleted their answers', note: 'Their answers are gone. The block and the flag stay.' });
      await refreshLinkJob({ ...ctx, db }, link.job_id);
      return;
    }
    await removeVisitor(db, visitor);
    await addLog(db, { jobId: link.job_id, at: ctx.clock.now(), step: 'read', title: 'Someone deleted their answers', note: 'Their answers and messages are gone.' });
    await refreshLinkJob({ ...ctx, db }, link.job_id);
  });
}

/** Deletes every visitor whose 30 days are up. Driven by the clock. Returns how many were removed. */
export async function purgeDue(ctx: Ctx): Promise<number> {
  return ctx.db.tx(async (db) => {
    const due = await db.query<VisitorRow>('SELECT * FROM link_visitors WHERE delete_after <= $1', [ts(ctx.clock.now())]);
    const jobs = new Set<string>();
    for (const v of due) {
      const link = await db.one<LinkRow>('SELECT * FROM links WHERE id = $1', [v.link_id]);
      await removeVisitor(db, v);
      if (link) jobs.add(link.job_id);
    }
    for (const jobId of jobs) await refreshLinkJob({ ...ctx, db }, jobId);
    return due.length;
  });
}

// ---------- the off switch ----------

export async function setLinkDisabled(ctx: Ctx, jobId: string, disabled: boolean): Promise<void> {
  await ctx.db.tx(async (db) => {
    const link = await linkForJob(db, jobId);
    if (!link || link.disabled === disabled) return;
    await db.query('UPDATE links SET disabled = $2 WHERE id = $1', [link.id, disabled]);
    await addLog(db, { jobId, at: ctx.clock.now(), step: 'student', title: disabled ? 'You switched the link off' : 'You switched the link back on', note: disabled ? 'Nobody can answer or ask anything through it now.' : 'People can answer again.' });
    await refreshLinkJob({ ...ctx, db }, jobId);
  });
}

// ---------- contact details unlock only when both say yes ----------

/** The student says yes to one person. That person is then shown call times on their own page. */
export async function offerCall(ctx: Ctx, jobId: string, visitorId: string): Promise<void> {
  await ctx.db.tx(async (db) => {
    const now = ctx.clock.now();
    const link = await linkForJob(db, jobId);
    const visitor = await visitorById(db, visitorId);
    if (!link || !visitor || visitor.link_id !== link.id) throw new LinkError('not_found', 'That person is not on this shortlist.');
    if (visitor.status !== 'finished') throw new LinkError('not_finished', 'You can only offer a call to someone who finished the questions.');
    if (visitor.student_says_yes) return;
    const student = await getStudent(db, (await getJob(db, jobId)).student_id);
    const times = suggestCallTimes(now, student.home_tz, visitor.tz ?? student.their_tz);
    await db.query('UPDATE link_visitors SET student_says_yes = TRUE, offered_times = $2::jsonb, offered_at = $3 WHERE id = $1', [visitor.id, json(times.map((t) => t.toISOString())), ts(now)]);
    await addLog(db, { jobId, at: now, step: 'student', title: `You offered ${visitor.first_name} a call`, note: `${visitor.first_name} sees ${numberWord(times.length)} times that suit both of you. Contact details stay hidden until ${visitor.first_name} says yes too.`, data: { link: { kind: 'offered', visitorId: visitor.id, visitor: visitor.first_name } } });
  });
}

/** The visitor says yes, picks one of the offered times and leaves a way to reach them. */
export async function acceptCall(ctx: Ctx, visitorId: string, input: { time: string; contact: string }): Promise<void> {
  await ctx.db.tx(async (db) => {
    const now = ctx.clock.now();
    const visitor = await visitorById(db, visitorId);
    if (!visitor) throw new LinkError('not_found', 'Start again from the link.');
    const link = (await db.one<LinkRow>('SELECT * FROM links WHERE id = $1', [visitor.link_id]))!;
    await requireOpen(db, link, now);
    if (visitor.status === 'blocked') throw new LinkError('blocked', 'This conversation is closed.');
    if (!visitor.student_says_yes) throw new LinkError('not_offered', 'There is no call to say yes to.');
    if (!(visitor.offered_times ?? []).includes(input.time)) throw new LinkError('time', 'Pick one of the times shown.');
    const contact = (input.contact ?? '').replace(/\s+/g, ' ').trim();
    if (contact.length < 3 || contact.length > 80) throw new LinkError('contact', 'Type a phone number or a handle, up to 80 characters.');
    await db.query('UPDATE link_visitors SET visitor_says_yes = TRUE, chosen_time = $2, contact = $3 WHERE id = $1', [visitor.id, input.time, contact]);
    const student = await getStudent(db, (await getJob(db, link.job_id)).student_id);
    await addLog(db, {
      jobId: link.job_id,
      at: now,
      step: 'read',
      title: `${visitor.first_name} said yes to a call`,
      note: `${formatDayTime(new Date(input.time), student.home_tz)} your time. You both said yes, so their contact is on your shortlist.`,
      data: { link: { kind: 'agreed', visitorId: visitor.id, visitor: visitor.first_name } },
    });
  });
}

// ---------- the student answers a question the assistant saved ----------

export type SavedQuestion = { id: string; visitor_id: string; message_id: string; asked: string; status: 'open' | 'answered'; created_at: Date };

/** Questions from this link that are still waiting for the student. People who were blocked are left out. */
export async function openQuestions(db: Db, linkId: string): Promise<(SavedQuestion & { first_name: string })[]> {
  return db.query(
    `SELECT q.*, v.first_name FROM link_questions q JOIN link_visitors v ON v.id = q.visitor_id
     WHERE v.link_id = $1 AND q.status = 'open' AND v.status <> 'blocked' ORDER BY q.created_at, v.seq, q.id`,
    [linkId],
  );
}

/** The student answers one saved question. The answer goes to the visitor who asked it, and to nobody else. */
export async function answerSavedQuestion(ctx: Ctx, jobId: string, questionId: string, text: string): Promise<SendResult> {
  const body = (text ?? '').trim();
  if (!body) throw new LinkError('empty', 'Write your answer first.');
  if (body.length > 1000) throw new LinkError('too_long', 'Keep your answer under 1,000 characters.');
  return ctx.db.tx(async (db) => {
    const now = ctx.clock.now();
    const link = await linkForJob(db, jobId);
    const question = link
      ? await db.one<SavedQuestion & { conversation_id: string | null }>(
          `SELECT q.*, v.conversation_id FROM link_questions q JOIN link_visitors v ON v.id = q.visitor_id WHERE q.id = $1 AND v.link_id = $2`,
          [questionId, link.id],
        )
      : null;
    if (!question?.conversation_id || question.status !== 'open') throw new LinkError('not_found', 'That question is no longer open.');
    // The student's own words. They still pass the policy checker: locked data never goes out.
    const result = await sendMessage({ ...ctx, db }, { conversationId: question.conversation_id, kind: 'student_reply', author: 'student', body, inReplyTo: question.message_id, approvedByStudent: true, key: `student:${questionId}` });
    if (result.sent) {
      await db.query("UPDATE link_questions SET status = 'answered', answered_at = $2 WHERE id = $1", [questionId, ts(now)]);
      await addLog(db, { jobId, conversationId: question.conversation_id, aboutMessageId: question.message_id, at: now, step: 'student', title: 'You answered a question from your link', note: 'It shows on their page, in your own words.' });
      await refreshLinkJob({ ...ctx, db }, jobId);
    }
    return result;
  });
}

// ---------- keeping the job's status line true ----------

export type Tally = { total: number; done: number; fits: VisitorRow[]; near: VisitorRow[]; others: VisitorRow[]; halfway: VisitorRow[]; blocked: VisitorRow[] };

/** Sorts visitors into groups by how many must-haves they meet. Within a group the order is when they finished. No scores. */
export function tally(visitors: VisitorRow[]): Tally {
  const finished = visitors.filter((v) => v.status === 'finished' && v.result).sort((a, b) => new Date(a.finished_at ?? 0).getTime() - new Date(b.finished_at ?? 0).getTime() || a.seq - b.seq);
  return {
    total: visitors.length,
    done: visitors.filter((v) => v.status !== 'started').length,
    fits: finished.filter((v) => v.result!.misses.length === 0),
    near: finished.filter((v) => v.result!.misses.length === 1),
    others: finished.filter((v) => v.result!.misses.length > 1),
    halfway: visitors.filter((v) => v.status === 'started'),
    blocked: visitors.filter((v) => v.status === 'blocked'),
  };
}

export function fitHeading(n: number): string {
  return n === 0 ? 'Nobody fits yet' : n === 1 ? 'One person fits' : `${cap(numberWord(n))} people fit`;
}

function settledFor(t: Tally): { title: string; detail: string } {
  if (t.fits.length === 0) return { title: 'No roommate fits yet', detail: t.done === 0 ? 'Nobody has finished the questions.' : `${cap(numberWord(t.done))} answered. Have a look at who came close.` };
  return { title: `${cap(numberWord(t.fits.length))} roommate${t.fits.length === 1 ? ' fits' : 's fit'}`, detail: 'You choose who to talk to' };
}

function settledSummary(t: Tally): string {
  const parts = [t.fits.length === 0 ? 'Nobody fits all your must-haves yet.' : `${fitHeading(t.fits.length)}. You choose who to talk to.`];
  if (t.near.length > 0) parts.push(t.near.length === 1 ? 'One more is close.' : `${cap(numberWord(t.near.length))} more are close.`);
  if (t.blocked.length > 0) parts.push(t.blocked.length === 1 ? 'I blocked one person.' : `I blocked ${numberWord(t.blocked.length)} people.`);
  return parts.join(' ');
}

/**
 * Rebuilds the job's progress and status line from the link's own records.
 * A roommate job has many conversations, so one person's unanswered question
 * must not put the whole job on hold: the job goes back to "running" and the
 * question waits on the shortlist.
 */
export async function refreshLinkJob(ctx: Ctx, jobId: string): Promise<void> {
  const { db } = ctx;
  const link = await linkForJob(db, jobId);
  if (!link) return;
  if (link.kind === 'friends') return refreshFriendsJob(ctx, jobId);
  const job = await getJob(db, jobId);
  const t = tally(await listVisitors(db, link.id));
  const waiting = (await openQuestions(db, link.id)).length;
  const detail: JobDetail = { ...job.detail, progress: t.total > 0 ? { done: t.done, total: t.total } : null, settledHeadline: undefined, stopHeadline: undefined };
  if (detail.settled) detail.settled = settledFor(t);
  let summary: string;
  if (job.status === 'stopped') summary = 'You stopped this job. The link is switched off.';
  else if (job.status === 'taken_over') summary = 'You took this over. The link is switched off.';
  else if (detail.settled) summary = settledSummary(t);
  else if (link.disabled) summary = 'The link is switched off.';
  else if (t.total === 0) summary = 'Your link is ready. Nobody has tapped it yet.';
  else summary = `Comparing answers with your must-haves. ${t.done} of ${t.total} done.`;
  if (waiting > 0 && job.status !== 'stopped' && job.status !== 'taken_over') summary += waiting === 1 ? ' One question is waiting for your answer.' : ` ${cap(numberWord(waiting))} questions are waiting for your answer.`;
  await updateJob(db, jobId, { status: job.status === 'needs_you' ? 'running' : job.status, detail, summary }, ctx.clock.now());
}

/** The morning: says who fits, and leaves the choice to the student. */
export async function summarizeLink(ctx: Ctx, jobId: string): Promise<void> {
  const { db } = ctx;
  const link = await linkForJob(db, jobId);
  if (!link) return;
  if (link.kind === 'friends') return summarizeFriends(ctx, jobId);
  const job = await getJob(db, jobId);
  if (job.status === 'stopped' || job.status === 'taken_over') return;
  const now = ctx.clock.now();
  const t = tally(await listVisitors(db, link.id));
  await updateJob(db, jobId, { detail: { ...job.detail, settled: settledFor(t) } }, now);
  await refreshLinkJob(ctx, jobId);
  await addLog(db, { jobId, at: now, step: 'report', title: 'Summed up the answers', note: settledSummary(t), data: { link: { kind: 'summary', fits: t.fits.length, near: t.near.length, blocked: t.blocked.length, halfway: t.halfway.length } } });
  // While the link stays open, sum up again each morning.
  if ((await linkState(db, link, now)) === 'open') {
    const student = await getStudent(db, job.student_id);
    const wake = nextWake(new Date(now.getTime() + 2 * 60_000), student);
    await enqueue(db, { kind: 'link_event', runAt: new Date(wake.getTime() - 60_000), payload: { type: 'summary', jobId }, key: `link-summary:${jobId}:${wake.toISOString()}`, now });
  }
}

// ---------- wording shown on the public page ----------

export function linkWording(link: LinkRow, student: StudentRow, now: Date, playbookId = 'roommates'): { headline: string; intro: string; footer: string; share: string } {
  const cfg = getPlaybook(playbookId).link ?? getPlaybook('roommates').link!;
  const hour = zonedParts(now, student.home_tz).hour;
  const vars = {
    firstName: student.first_name,
    possessive: student.possessive_pronoun,
    state: hour >= 21 || hour < 8 ? 'asleep' : 'away right now',
    SubjectIs: student.subject_pronoun === 'they' ? "They're" : `${cap(student.subject_pronoun)}'s`,
    what: link.what,
    Count: cap(numberWord(link.questions.length)),
  };
  return { headline: fill(cfg.headline, vars), intro: fill(cfg.intro, vars), footer: fill(cfg.footer, vars), share: fill(cfg.shareText, vars) };
}
