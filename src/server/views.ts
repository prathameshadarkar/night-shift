// What each student screen shows, read from the database. Nothing here is typed
// in by hand: status lines, steps and times all come from jobs, messages and the
// decision log.
import { formatTime, formatTimeShort, formatWeekday, formatWeekdayShort, isOpen, zonedParts, type OfficeHours } from '@/core/time';
import type { JobStatus, Plan } from '@/core/types';
import type { App } from './app';
import { getFacts, conversationForJob, getJob, isStopAll, listItems, listJobs, listLog, listMessages, nightStart, planHistory, type ItemRow, type JobRow, type LogRow, type MessageRow } from './engine/store';
import { getPlaybook, listPlaybooks, playbooksInTileOrder } from './playbooks';
import { lookAhead, officeLine, TILES, usualHours, type LookAhead } from './proactive';

export function numberWord(n: number): string {
  return ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][n] ?? String(n);
}

function lowerFirst(text: string): string {
  return /^[A-Z][a-z]/.test(text) ? text[0].toLowerCase() + text.slice(1) : text;
}

export type Zones = {
  their: { city: string; day: string; dayShort: string; time: string; open: boolean };
  home: { city: string; day: string; dayShort: string; time: string };
};

export function zones(a: App): Zones {
  const s = a.student;
  return {
    their: { city: s.their_city, day: formatWeekday(a.now, s.their_tz), dayShort: formatWeekdayShort(a.now, s.their_tz), time: formatTime(a.now, s.their_tz), open: isOpen(a.now, usualHours(s.their_tz)) },
    home: { city: s.home_city, day: formatWeekday(a.now, s.home_tz), dayShort: formatWeekdayShort(a.now, s.home_tz), time: formatTime(a.now, s.home_tz) },
  };
}

function tileFor(job: JobRow): string {
  return TILES[job.playbook_id]?.tile ?? getPlaybook(job.playbook_id).tile;
}

function wakeLabel(a: App): string {
  const [h, m] = a.student.wake_time.split(':').map(Number);
  return m === 0 ? `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}` : `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

const STATUS_LABEL: Record<JobStatus, string> = { draft: 'Draft', planned: 'Needs your OK', running: 'Working', needs_you: 'Needs you', done: 'Done', stopped: 'Stopped', taken_over: 'Yours' };

/** "Registrar", "Bank", "Roommates": the short name for a job on the status screens. */
function shortTitle(job: JobRow): string {
  const p = getPlaybook(job.playbook_id);
  return p.shortTitle ?? (job.channel === 'link' ? p.name : job.title);
}

function jobHref(job: JobRow): string {
  if (job.status === 'planned') return `/jobs/${job.id}/plan`;
  return job.channel === 'link' ? `/jobs/${job.id}/shortlist` : `/jobs/${job.id}`;
}

// ---------- Tonight ----------

export type TonightCard = { id: string; href: string; tile: string; title: string; status: string; needsYou: boolean; summary: string; progress: { done: number; total: number } | null };

export type TonightView = { zones: Zones; heading: string; sub: string; cards: TonightCard[]; stopped: boolean };

export async function tonightView(a: App): Promise<TonightView> {
  const { db, student, now } = a;
  const wake = nightStart(now, student);
  // Until the next evening's check-in, "tonight" still means the night that just ended,
  // so last night's jobs stay reachable through the day.
  const beforeCheckIn = zonedParts(now, student.home_tz).hour < Number(student.checkin_time.split(':')[0]);
  const night = beforeCheckIn && now.getTime() - wake.getTime() < 14 * 3_600_000 ? new Date(wake.getTime() - 86_400_000) : wake;
  const all = await listJobs(db, student.id);
  const active = all.filter((j) => j.approved_at && (new Date(j.approved_at) >= night || j.status === 'running' || j.status === 'needs_you'));
  const waiting = all.filter((j) => j.status === 'planned');
  const changed = await db.one<{ n: number }>(
    `SELECT COUNT(DISTINCT pv.job_id)::int AS n FROM plan_versions pv JOIN jobs j ON j.id = pv.job_id
     WHERE j.student_id = $1 AND pv.version > 1 AND pv.created_at >= $2 AND j.approved_at IS NOT NULL AND pv.created_at >= j.approved_at`,
    [student.id, night.toISOString()],
  );
  const n = active.length;
  const plans = changed?.n ?? 0;
  const stopped = await isStopAll(db);
  const working = active.filter((j) => j.status === 'running' || j.status === 'needs_you').length;
  const allStopped = n > 0 && working === 0 && active.every((j) => j.status === 'stopped');
  const heading =
    stopped || allStopped ? 'Everything is stopped' : n === 0 ? 'Nothing is running tonight' : working === 0 ? 'Nothing is running right now' : `I'm working on ${numberWord(n)} thing${n === 1 ? '' : 's'}`;
  const changedLine = plans > 0 ? `I changed ${numberWord(plans)} plan${plans === 1 ? '' : 's'} tonight. ` : '';
  const sub = stopped
    ? 'You stopped everything. Nothing is being sent.'
    : n === 0
      ? 'Hand something off and I will take it from there.'
      : working === 0
        ? `${changedLine}What I did is below.`
        : `${changedLine}Report at ${wakeLabel(a)}.`;
  // What needs the student comes first, then what is still running, then the rest.
  const rank = (j: JobRow) => (j.status === 'needs_you' ? 0 : j.status === 'running' ? 1 : j.status === 'planned' ? 3 : 2);
  const ordered = [...active, ...waiting].sort((x, y) => rank(x) - rank(y));
  const cards = ordered.map((j) => ({
    id: j.id,
    href: jobHref(j),
    tile: tileFor(j),
    title: shortTitle(j),
    status: STATUS_LABEL[j.status],
    needsYou: j.status === 'needs_you',
    summary: j.summary || (j.status === 'planned' ? 'The plan is ready. Nothing is sent until you approve the limits.' : j.status === 'running' ? 'Sent. Waiting for their answer.' : ''),
    progress: j.detail.progress ?? null,
  }));
  return { zones: zones(a), heading, sub, cards, stopped };
}

// ---------- Handoff ----------

export type HandoffTile = { id: string; name: string; tile: string; built: boolean; link: boolean };

export function handoffTiles(): HandoffTile[] {
  const built = new Map(listPlaybooks().map((p) => [p.id, p]));
  const order = Object.keys(TILES);
  const tiles: HandoffTile[] = order.map((id) => ({ id, name: TILES[id].name, tile: TILES[id].tile, built: built.has(id), link: built.get(id)?.channel === 'link' }));
  for (const p of playbooksInTileOrder()) if (!order.includes(p.id)) tiles.push({ id: p.id, name: p.name, tile: p.tile, built: true, link: p.channel === 'link' });
  return tiles;
}

// ---------- The plan ----------

export type PlanView = {
  job: { id: string; title: string; status: JobStatus; who: string };
  bubble: string;
  hoursLine: { strong: string; rest: string };
  source: string;
  plan: Plan;
  others: { tile: string; name: string }[];
  editable: boolean;
};

function closeLabel(hours: OfficeHours): string {
  const [h, m] = hours.close.split(':').map(Number);
  return m === 0 ? `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}` : `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

export async function planView(a: App, jobId: string): Promise<PlanView | null> {
  const job = await ownJob(a, jobId);
  if (!job) return null;
  const { db, student, now } = a;
  const conv = await conversationForJob(db, job.id);
  const versions = await planHistory(db, job.id);
  const plan = versions[versions.length - 1];
  const lookup = await db.one<{ source_title: string }>('SELECT source_title FROM lookups WHERE job_id = $1 ORDER BY id LIMIT 1', [job.id]);
  const hours = conv.office_hours;
  let hoursLine = { strong: '', rest: '' };
  if (hours) {
    if (isOpen(now, hours)) hoursLine = { strong: `They're open until ${closeLabel(hours)},`, rest: ' so I can start now.' };
    else {
      const start = job.detail.startAt ? new Date(job.detail.startAt) : now;
      hoursLine = { strong: "They're closed now.", rest: ` I will send it when they open, at ${formatTimeShort(start, student.their_tz)} their time.` };
    }
  }
  const others = (await listJobs(db, student.id)).filter((j) => j.id !== job.id && (j.status === 'running' || j.status === 'needs_you')).map((j) => ({ tile: tileFor(j), name: shortTitle(j) }));
  return {
    job: { id: job.id, title: job.title, status: job.status, who: job.detail.who ?? getPlaybook(job.playbook_id).counterpart },
    bubble: job.detail.bubble ?? '',
    hoursLine,
    source: lookup?.source_title ?? '',
    plan: { version: plan.version, steps: plan.steps, reason: plan.reason },
    others,
    editable: job.status === 'planned',
  };
}

// ---------- The night brief ----------

export type BriefView = {
  job: { id: string; title: string; status: JobStatus };
  share: { id: string; label: string; on: boolean }[];
  agree: { id: string; label: string; on: boolean }[];
  wake: { id: string; label: string; on: boolean }[];
  firstMessage: string;
  sendsWhen: string;
  to: string;
  studentWritesFirst: boolean;
  /** Where the student writes the first email herself: questions that draw out something real. */
  prompts: string[];
  /** Her saved facts (never locked ones), so her own draft can be checked against them on her screen. */
  reviewFacts: { label: string; value: string }[];
};

export async function briefView(a: App, jobId: string): Promise<BriefView | null> {
  const job = await ownJob(a, jobId);
  if (!job || !job.detail.proposed) return null;
  const conv = await conversationForJob(a.db, job.id);
  const open = conv.office_hours ? isOpen(a.now, conv.office_hours) : true;
  const start = job.detail.startAt ? new Date(job.detail.startAt) : a.now;
  const p = job.detail.proposed;
  return {
    job: { id: job.id, title: job.title, status: job.status },
    share: p.share.map((c) => ({ id: c.id, label: c.label, on: c.on })),
    agree: p.agree.map((c) => ({ id: c.id, label: c.label, on: c.on })),
    wake: p.wake.map((c) => ({ id: c.id, label: c.label, on: c.on })),
    firstMessage: job.first_message ?? '',
    sendsWhen: open ? 'sends now' : `sends at ${formatTimeShort(start, a.student.their_tz)} their time`,
    to: job.title,
    studentWritesFirst: getPlaybook(job.playbook_id).rules.studentWritesFirst,
    prompts: getPlaybook(job.playbook_id).rules.studentWritesFirst ? getPlaybook(job.playbook_id).writingPrompts : [],
    reviewFacts: getPlaybook(job.playbook_id).rules.studentWritesFirst ? (await getFacts(a.db, a.student.id)).filter((f) => f.sensitivity !== 'locked').map((f) => ({ label: f.label, value: f.value })) : [],
  };
}

// ---------- The agent at work ----------

export type WorkStep = { title: string; note: string; done: boolean };

export type WorkingView = {
  job: { id: string; title: string; status: JobStatus; summary: string };
  /** The message the steps are about. Null before any answer has come. */
  reply: { at: string; body: string } | null;
  heading: string;
  steps: WorkStep[];
  planChange: string | null;
  stopped: boolean;
  takenOver: boolean;
  needsYou: boolean;
  /** True for a job that runs on a shared link: its screen is the shortlist. */
  link: boolean;
};

const SIX: LogRow['step'][] = ['read', 'replan', 'check_limits', 'write', 'safety_check', 'send', 'hold', 'ask_student', 'wake', 'flag', 'stop', 'student'];

export async function workingView(a: App, jobId: string): Promise<WorkingView | null> {
  const job = await ownJob(a, jobId);
  if (!job) return null;
  const { db, student } = a;
  const conv = await conversationForJob(db, job.id);
  const messages = await listMessages(db, conv.id);
  const log = await listLog(db, job.id);
  const last = [...messages].reverse().find((m) => m.direction === 'in' && m.status === 'received');
  let steps: WorkStep[];
  let heading = "What I'm doing about it";
  let planChange: string | null = null;
  if (last) {
    const about = log.filter((l) => l.about_message_id === last.id && SIX.includes(l.step));
    steps = about.map((l) => ({ title: l.title, note: l.note, done: true }));
    const pending = await db.one<{ run_at: Date }>("SELECT run_at FROM queue WHERE kind = 'send' AND status = 'pending' AND payload->>'inReplyTo' = $1 ORDER BY id LIMIT 1", [last.id]);
    if (pending) steps.push({ title: 'Send it', note: `Going out at ${formatTime(new Date(pending.run_at), student.home_tz)}.`, done: false });
    const replan = about.find((l) => l.step === 'replan' && typeof l.data?.explain === 'string');
    planChange = replan ? String(replan.data.explain) : null;
  } else {
    heading = "What I've done so far";
    steps = log.filter((l) => ['handoff', 'lookup', 'plan', 'approve', 'send', 'follow_up', 'stop', 'student'].includes(l.step)).map((l) => ({ title: l.title, note: l.note, done: true }));
    const pending = await db.one<{ run_at: Date }>("SELECT run_at FROM queue WHERE kind = 'send_first' AND status = 'pending' AND payload->>'jobId' = $1 LIMIT 1", [job.id]);
    if (pending) steps.push({ title: 'Send your first email', note: `Going out at ${formatTime(new Date(pending.run_at), student.home_tz)}, when they open.`, done: false });
  }
  return {
    job: { id: job.id, title: job.title, status: job.status, summary: job.summary },
    reply: last ? { at: formatTime(new Date(last.at), student.home_tz), body: last.body } : null,
    heading,
    steps,
    planChange,
    stopped: job.status === 'stopped',
    takenOver: job.status === 'taken_over',
    needsYou: job.status === 'needs_you',
    link: job.channel === 'link',
  };
}

// ---------- The conversation with its decision log ----------

export type ConversationEntry =
  | { type: 'message'; id: string; side: 'me' | 'them'; label: string; body: string; aside: boolean }
  | { type: 'answered'; id: string; text: string }
  | { type: 'stopped'; id: string; title: string; text: string };

export type ConversationView = {
  job: { id: string; title: string; status: JobStatus };
  timesNote: string;
  entries: ConversationEntry[];
  /** Open things in this job the student can answer. */
  open: { id: string; title: string; suggestion: { label: string; draft: string } | null }[];
  canReply: boolean;
  link: boolean;
};

export async function conversationView(a: App, jobId: string): Promise<ConversationView | null> {
  const job = await ownJob(a, jobId);
  if (!job) return null;
  const { db, student } = a;
  const conv = await conversationForJob(db, job.id);
  const messages = await listMessages(db, conv.id);
  const log = await listLog(db, job.id);
  const entries: ConversationEntry[] = [];
  const time = (m: MessageRow) => formatTime(new Date(m.at), student.home_tz);
  for (const m of messages) {
    const who = m.author === 'student' ? student.first_name : m.author === 'assistant' ? `${student.first_name}'s assistant` : m.author === 'counterpart' ? conv.counterpart_name : 'Unknown sender';
    entries.push({ type: 'message', id: m.id, side: m.direction === 'out' ? 'me' : 'them', label: `${who}, ${time(m)}`, body: m.body, aside: m.status === 'set_aside' });
    if (m.direction !== 'in') continue;
    const about = log.filter((l) => l.about_message_id === m.id);
    const stop = about.find((l) => ['hold', 'ask_student', 'wake', 'flag'].includes(l.step));
    const left = about.find((l) => l.step === 'student' || (l.step === 'stop' && l.title === 'Did nothing'));
    const limits = about.find((l) => l.step === 'check_limits');
    const replied = about.some((l) => l.step === 'write') && !about.some((l) => l.title === 'The safety check stopped the reply');
    if (stop) entries.push({ type: 'stopped', id: `stop-${m.id}`, title: stop.title, text: stop.note });
    else if (left) entries.push({ type: 'answered', id: `left-${m.id}`, text: `${left.title}. ${left.note}` });
    else if (replied && limits) entries.push({ type: 'answered', id: `ok-${m.id}`, text: `I answered because ${whyAllowed(limits, job)}` });
    else {
      const quiet = about.find((l) => l.step === 'stop');
      if (quiet) entries.push({ type: 'answered', id: `quiet-${m.id}`, text: `${quiet.title}. ${quiet.note}` });
    }
  }
  const items = (await listItems(db, student.id)).filter((i) => i.job_id === job.id && i.status !== 'done' && ['decision', 'question', 'wake'].includes(i.kind));
  return {
    job: { id: job.id, title: job.title, status: job.status },
    timesNote: `All times are ${student.home_city} time`,
    entries,
    open: items.map((i) => ({ id: i.id, title: i.title, suggestion: i.suggestion })),
    canReply: job.status !== 'stopped' && job.status !== 'planned' && !(await isStopAll(db)),
    link: job.channel === 'link',
  };
}

// ---------- The morning report ----------

export type MorningView = {
  when: string;
  heading: string;
  /** onLink: the job runs on a shared link, so there is no email to reply to. The row leads to the job's own screen. */
  top: { id: string; jobId: string; title: string; detail: string; suggestion: { label: string; draft: string } | null; kind: ItemRow['kind']; onLink: boolean } | null;
  more: { id: string; jobId: string; title: string; onLink: boolean }[];
  later: { id: string; jobId: string; title: string }[];
  settled: { id: string; href: string; tile: string; title: string; detail: string }[];
  flags: { id: string; href: string; tile: string; title: string; detail: string }[];
  tonight: { kind: string; title: string; why: string; checkin: string; reminded: boolean } | null;
};

function checkinLabel(a: App): string {
  const [h, m] = a.student.checkin_time.split(':').map(Number);
  return m === 0 ? `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}` : `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

export async function morningView(a: App): Promise<MorningView> {
  const { db, student, now } = a;
  const since = new Date(nightStart(now, student).getTime() - 86_400_000);
  const items = await listItems(db, student.id);
  const needing = items.filter((i) => ['decision', 'question', 'wake'].includes(i.kind));
  const open = needing.filter((i) => i.status === 'open');
  const later = needing.filter((i) => i.status === 'later');
  const top = open[0] ?? null;
  const n = open.length;
  const heading = n === 0 ? 'Nothing needs you' : `${numberWord(n)[0].toUpperCase()}${numberWord(n).slice(1)} decision${n === 1 ? ' needs' : 's need'} you`;
  const everyJob = await listJobs(db, student.id);
  const onLink = (jobId: string) => everyJob.find((j) => j.id === jobId)?.channel === 'link';
  const jobs = everyJob.filter((j) => j.approved_at && new Date(j.updated_at) >= since);
  const row = (j: JobRow, title: string, detail: string) => ({ id: j.id, href: j.channel === 'link' ? `/jobs/${j.id}/shortlist` : `/jobs/${j.id}/conversation`, tile: tileFor(j), title, detail });
  // The job the student has to decide about comes first, so its good news sits next to its question.
  jobs.sort((x, y) => Number(y.status === 'needs_you') - Number(x.status === 'needs_you'));
  // A "nothing settled yet" line that only repeats the decision shown above it is left out.
  const repeatsDecision = (j: JobRow) => open.some((i) => i.job_id === j.id && i.title === j.detail.settled?.detail);
  const settled = jobs.filter((j) => j.detail.settled && !repeatsDecision(j)).map((j) => row(j, j.detail.settled!.title, [j.detail.settled!.detail, ...(j.detail.flags ?? [])].filter(Boolean).join('. ').replace(/\.\./g, '.')));
  const flags = jobs.filter((j) => !j.detail.settled && (j.detail.flags ?? []).length > 0).map((j) => row(j, j.title, (j.detail.flags ?? []).join(' ')));
  const ahead = await lookAhead(db, student, now);
  const first = ahead.tonight[0];
  let reminded = false;
  if (first) {
    const r = await db.one('SELECT id FROM reminders WHERE student_id = $1 AND about = $2 AND remind_at > $3', [student.id, `suggestion:${first.kind}`, now.toISOString()]);
    reminded = !!r;
  }
  return {
    when: `${formatWeekday(now, student.home_tz)}, ${formatTime(now, student.home_tz)}`,
    heading,
    top: top ? { id: top.id, jobId: top.job_id, title: top.title, detail: top.detail, suggestion: top.suggestion, kind: top.kind, onLink: onLink(top.job_id) } : null,
    more: open.slice(1).map((i) => ({ id: i.id, jobId: i.job_id, title: i.title, onLink: onLink(i.job_id) })),
    later: later.map((i) => ({ id: i.id, jobId: i.job_id, title: i.title })),
    settled,
    flags,
    tonight: first ? { kind: first.kind, title: first.title, why: first.morning, checkin: checkinLabel(a), reminded } : null,
  };
}

// ---------- The evening check-in ----------

export type CheckInView = { zones: Zones; firstName: string; heading: string; officeLine: string; ahead: LookAhead; greeting: string; /** Kinds of suggestion the student asked to be reminded of at this check-in. */ reminded: string[] };

export async function checkInView(a: App): Promise<CheckInView> {
  const ahead = await lookAhead(a.db, a.student, a.now);
  const n = ahead.tonight.length + ahead.canWait.length + ahead.handled.length;
  const hour = zonedParts(a.now, a.student.home_tz).hour;
  const greeting = hour < 12 ? 'Morning' : hour < 17 ? 'Afternoon' : 'Evening';
  const noticed = ahead.mode === 'wait' ? "I haven't looked ahead." : n === 0 ? 'Nothing needs you tonight.' : n === 1 ? 'I noticed one thing.' : 'I noticed a few things.';
  const due = await a.db.query<{ about: string }>("SELECT about FROM reminders WHERE student_id = $1 AND about LIKE 'suggestion:%' AND remind_at <= $2 AND remind_at > $3", [a.student.id, a.now.toISOString(), new Date(a.now.getTime() - 12 * 3_600_000).toISOString()]);
  const reminded = due.map((r) => r.about.slice('suggestion:'.length));
  // What she asked to be reminded of comes first.
  ahead.tonight.sort((x, y) => Number(reminded.includes(y.kind)) - Number(reminded.includes(x.kind)));
  return { zones: zones(a), firstName: a.student.first_name, heading: `${greeting}, ${a.student.first_name}. ${noticed}`, officeLine: officeLine(a.now, a.student), ahead, greeting, reminded };
}

/** "you said I may share both." Built from what the limits check recorded for that message. */
function whyAllowed(limits: LogRow, job: JobRow): string {
  const facts = typeof limits.data?.facts === 'number' ? limits.data.facts : 0;
  const agrees = Array.isArray(limits.data?.agrees) ? (limits.data.agrees as string[]) : [];
  const label = job.brief?.mayAgree.find((o) => o.id === agrees[0])?.label;
  if (facts > 0 && agrees.length === 0) return `you said I may share ${facts === 1 ? 'it' : facts === 2 ? 'both' : 'all of them'}.`;
  if (facts === 0 && label) return `you said I may agree to this: ${label}.`;
  if (facts > 0 && label) return `you said I may share what they asked for and agree to this: ${label}.`;
  return lowerFirst(limits.note);
}

/** A job the current student owns, or null. */
export async function ownJob(a: App, jobId: string): Promise<JobRow | null> {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(jobId)) return null;
  const job = await getJob(a.db, jobId).catch(() => null);
  return job && job.student_id === a.student.id ? job : null;
}
