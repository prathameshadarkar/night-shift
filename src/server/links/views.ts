// What the three link screens show, worked out from the records.
//
// The public page gets only: the fixed wording, the fixed questions, and this one
// visitor's own answers and messages. Nothing about the student beyond a first
// name and what she is looking for, and nothing at all about other visitors.
import { callTimeLabel } from '@/core/roommates/call-times';
import { numberWord, type Weight } from '@/core/roommates/compare';
import { formatLongDay, formatTime } from '@/core/time';
import type { Db } from '../db/client';
import { getFacts, getJob, getStudent, type StudentRow } from '../engine/store';
import { getPlaybook } from '../playbooks';
import { answersOf, fitHeading, latestRoommateLink, linkByToken, linkForJob, linkState, linkWording, listVisitors, messagesOf, ROOMS, tally, visitorByKey, type LinkRow, type LinkState, type VisitorRow } from './engine';

function cap(text: string): string {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

function lowerFirst(text: string): string {
  return /^[A-Z][a-z]/.test(text) ? text[0].toLowerCase() + text.slice(1) : text;
}

// ---------- the public page ----------

export type ChatLine = { from: 'you' | 'assistant' | 'student'; text: string };
export type Wording = { headline: string; intro: string; footer: string };

export type LinkPageView =
  | { state: 'missing' }
  | { state: 'off'; canDelete: boolean }
  | { state: 'expired'; canDelete: boolean }
  | { state: 'consent'; wording: Wording; studentName: string; rooms: { id: string; alt: string }[]; questionCount: string; deleteAfterDays: number }
  | { state: 'question'; wording: Wording; studentName: string; name: string; index: number; total: number; question: { id: string; text: string; options: { id: string; label: string }[] }; chat: ChatLine[]; canAsk: boolean }
  | {
      state: 'finished';
      wording: Wording;
      studentName: string;
      name: string;
      chat: ChatLine[];
      canAsk: boolean;
      offer: null | { times: { iso: string; yours: string; theirs: string }[]; agreed: string | null };
    }
  | { state: 'blocked'; wording: Wording; studentName: string };

async function chatOf(db: Db, visitor: VisitorRow): Promise<ChatLine[]> {
  const rows = await messagesOf(db, visitor);
  return rows.map((m) => ({ from: m.direction === 'in' ? 'you' : m.author === 'student' ? 'student' : 'assistant', text: m.body }));
}

export async function linkPageView(db: Db, token: string, rawKey: string | null | undefined, now: Date): Promise<LinkPageView> {
  const link = await linkByToken(db, token);
  if (!link) return { state: 'missing' };
  const job = await getJob(db, link.job_id);
  const student = await getStudent(db, job.student_id);
  const visitor = await visitorByKey(db, link, rawKey);
  const state = await linkState(db, link, now);
  if (state === 'off') return { state: 'off', canDelete: !!visitor };
  if (state === 'expired') return { state: 'expired', canDelete: !!visitor };
  const w = linkWording(link, student, now);
  const wording = { headline: w.headline, intro: w.intro, footer: w.footer };
  if (!visitor) {
    return { state: 'consent', wording, studentName: student.first_name, rooms: ROOMS.map((r) => ({ ...r })), questionCount: numberWord(link.questions.length), deleteAfterDays: link.delete_after_days };
  }
  if (visitor.status === 'blocked') return { state: 'blocked', wording, studentName: student.first_name };
  const chat = await chatOf(db, visitor);
  const canAsk = visitor.messages < link.max_messages_per_visitor && link.messages_total < link.max_messages_total;
  if (visitor.status === 'started') {
    const answers = await answersOf(db, visitor.id);
    const index = link.questions.findIndex((q) => !q.options.some((o) => o.id === answers[q.id]));
    const q = link.questions[index === -1 ? link.questions.length - 1 : index];
    return {
      state: 'question',
      wording,
      studentName: student.first_name,
      name: visitor.first_name,
      index: (index === -1 ? link.questions.length - 1 : index) + 1,
      total: link.questions.length,
      question: { id: q.id, text: q.text, options: q.options.map((o) => ({ id: o.id, label: o.label })) },
      chat,
      canAsk,
    };
  }
  const visitorTz = visitor.tz ?? student.their_tz;
  const offer = visitor.student_says_yes
    ? {
        times: (visitor.offered_times ?? []).map((iso) => ({ iso, yours: callTimeLabel(new Date(iso), visitorTz), theirs: `${callTimeLabel(new Date(iso), student.home_tz)} in ${student.home_city}` })),
        agreed: visitor.visitor_says_yes && visitor.chosen_time ? callTimeLabel(new Date(visitor.chosen_time), visitorTz) : null,
      }
    : null;
  return { state: 'finished', wording, studentName: student.first_name, name: visitor.first_name, chat, canAsk, offer };
}

// ---------- the shortlist ----------

export type ShortlistCard = {
  visitorId: string;
  name: string;
  room: string;
  headline: string;
  /** True when one must-have is missed. */
  near: boolean;
  rows: { label: string; value: string; miss: boolean }[];
  /** A contact appears only in the "agreed" state, which needs a yes from both sides. */
  call: { state: 'none' } | { state: 'offered' } | { state: 'agreed'; when: string; contact: string };
};

export type ShortlistView = {
  jobId: string;
  heading: string;
  mustHaveLine: string;
  cards: ShortlistCard[];
  blocked: { strong: string; rest: string } | null;
  footnote: string;
  /** Questions from visitors that the assistant could not answer and saved. */
  saved: { itemId: string; name: string; asked: string }[];
  link: LinkState;
  tapped: number;
};

function cardFor(v: VisitorRow, link: LinkRow, student: StudentRow): ShortlistCard {
  const r = v.result!;
  const rows: ShortlistCard['rows'] = [];
  for (const q of link.questions.filter((x) => x.onCard)) {
    const row = r.rows.find((x) => x.questionId === q.id);
    if (!row) continue;
    const missed = !row.fits && row.weight === 'must';
    rows.push({ label: row.short, value: missed ? (row.note ?? row.shown) : row.shown, miss: missed });
  }
  for (const m of r.misses) {
    if (link.questions.find((q) => q.id === m.questionId)?.onCard) continue;
    rows.push({ label: m.short, value: m.text, miss: true });
  }
  if (r.differences.length > 0) rows.push({ label: 'Differs', value: r.differences.length === 1 ? r.differences[0] : `${r.differences[0]} (and ${numberWord(r.differences.length - 1)} more)`, miss: false });
  const call: ShortlistCard['call'] =
    v.student_says_yes && v.visitor_says_yes && v.contact && v.chosen_time
      ? { state: 'agreed', when: `${callTimeLabel(new Date(v.chosen_time), student.home_tz)} your time`, contact: v.contact }
      : v.student_says_yes
        ? { state: 'offered' }
        : { state: 'none' };
  return { visitorId: v.id, name: v.first_name, room: v.room, headline: r.headline, near: r.misses.length === 1, rows, call };
}

export async function shortlistView(db: Db, jobId: string, now: Date): Promise<ShortlistView | null> {
  const link = await linkForJob(db, jobId);
  if (!link) return null;
  const job = await getJob(db, jobId);
  const student = await getStudent(db, job.student_id);
  const visitors = await listVisitors(db, link.id);
  const t = tally(visitors);
  const musts = link.preferences.filter((p) => p.weight === 'must' && p.label).map((p) => p.label);

  const notes: string[] = [];
  if (t.others.length === 1) notes.push(`One person ${lowerFirst(t.others[0].result!.misses[0].differs)}.`);
  else if (t.others.length > 1) notes.push(`${cap(numberWord(t.others.length))} people miss more than one of your must-haves.`);
  if (t.halfway.length === 1) notes.push('One stopped halfway.');
  else if (t.halfway.length > 1) notes.push(`${cap(numberWord(t.halfway.length))} stopped halfway.`);
  notes.push("I can't verify who anyone is, so start with a video call.");

  let blocked: ShortlistView['blocked'] = null;
  if (t.blocked.length === 1) blocked = { strong: 'I blocked one person.', rest: `${t.blocked[0].blocked_for ?? 'They asked for money.'} Don't pay anyone you haven't met.` };
  else if (t.blocked.length > 1) blocked = { strong: `I blocked ${numberWord(t.blocked.length)} people.`, rest: "They asked for money or tried to give me instructions. Don't pay anyone you haven't met." };

  const open = await db.query<{ id: string; body: string; conversation_id: string }>(
    `SELECT i.id, m.body, m.conversation_id FROM items i JOIN messages m ON m.id = i.about_message_id
     WHERE i.job_id = $1 AND i.status = 'open' AND i.kind IN ('decision', 'question') ORDER BY i.created_at, i.id`,
    [jobId],
  );
  const saved = open.flatMap((o) => {
    const v = visitors.find((x) => x.conversation_id === o.conversation_id);
    return v && v.status !== 'blocked' ? [{ itemId: o.id, name: v.first_name, asked: o.body }] : [];
  });

  return {
    jobId,
    heading: fitHeading(t.fits.length),
    mustHaveLine: musts.length > 0 ? `Your must-haves: ${musts.join(', ')}.` : 'You set no must-haves.',
    cards: [...t.fits, ...t.near].map((v) => cardFor(v, link, student)),
    blocked,
    footnote: notes.join(' '),
    saved,
    link: await linkState(db, link, now),
    tapped: t.total,
  };
}

// ---------- the "Find roommates" screen ----------

export type SetupView = {
  /** The link the student already has, if any. */
  existing: null | { jobId: string; token: string; state: LinkState; what: string; shareText: string; openUntil: string; tapped: number; summary: string };
  defaultGoal: string;
  questions: { id: string; short: string; prefs: { id: string; label: string }[]; startPref: string; startWeight: Weight }[];
  facts: { key: string; label: string; value: string }[];
  household: { id: string; label: string }[];
};

export async function setupView(db: Db, studentId: string, now: Date): Promise<SetupView> {
  const student = await getStudent(db, studentId);
  const playbook = getPlaybook('roommates');
  const cfg = playbook.link!;
  const link = await latestRoommateLink(db, studentId);
  let existing: SetupView['existing'] = null;
  if (link) {
    const job = await getJob(db, link.job_id);
    if (job.status === 'running' || job.status === 'needs_you') {
      const until = new Date(link.expires_at);
      existing = {
        jobId: job.id,
        token: link.token,
        state: await linkState(db, link, now),
        what: link.what,
        shareText: linkWording(link, student, now).share,
        openUntil: `${formatLongDay(until, student.home_tz)}, ${formatTime(until, student.home_tz)} your time`,
        tapped: (await listVisitors(db, link.id)).length,
        summary: job.summary,
      };
    }
  }
  const facts = await getFacts(db, studentId);
  return {
    existing,
    defaultGoal: 'Find me two roommates for August.',
    questions: cfg.questions.map((q) => ({ id: q.id, short: q.short ?? cap(q.topic), prefs: q.prefs.map((p) => ({ id: p.id, label: cap(p.label) })), startPref: q.startPref ?? q.prefs[0]?.id ?? '', startWeight: q.startWeight })),
    facts: facts.filter((f) => playbook.defaults.mayShare.includes(f.key) && f.sensitivity === 'normal').map((f) => ({ key: f.key, label: f.label, value: f.value })),
    household: (cfg.household?.choices ?? []).map((c) => ({ id: c.id, label: cap(c.label.replace(/^an?\s+/, '')) })),
  };
}
