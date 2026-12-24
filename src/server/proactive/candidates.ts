// Finding candidates: plain code, no AI.
//
// Five things are watched for, and each uses only what the student gave the app
// (jobs, confirmed deadlines, saved limits, followed pages). It never reads an
// inbox, and it never invents a reason to make contact.
//   1. A deadline that needs an answer from someone first
//   2. A reply that should have come by now
//   3. One job blocking another
//   4. Two plans that clash
//   5. An official page the student follows that has changed
import { dayTokens, timeTokens } from '@/core/policy/patterns';
import { bothZones, formatClock, formatLongDay, formatMonthDay, formatWeekday, minutesUntilClose, MONTH_NAMES, nextOpen, openMinutesBetween, zonedParts, zonedToUtc, type OfficeHours } from '@/core/time';
import type { Db } from '../db/client';
import type { DeadlineRow } from '../deadlines';
import type { JobRow, StudentRow } from '../engine/store';
import { listPlaybooks } from '../playbooks';

/** Two weeks for a slow office to answer, plus five days to act on the answer. */
export const LEAD_DAYS = 19;

/** Two working days with no answer is when "they haven't replied yet" becomes worth raising. */
export const OVERDUE_WORKING_HOURS = 16;

export const TILES: Record<string, { tile: string; name: string }> = {
  'university-office': { tile: 'tile-university', name: 'University' },
  bank: { tile: 'tile-bank', name: 'Bank' },
  roommates: { tile: 'tile-roommates', name: 'Roommates' },
  phone: { tile: 'tile-phone', name: 'Phone' },
  utilities: { tile: 'tile-utilities', name: 'Utilities' },
  'teaching-job': { tile: 'tile-teaching', name: 'Teaching job' },
  insurance: { tile: 'tile-insurance', name: 'Insurance' },
  arrival: { tile: 'tile-arrival', name: 'Arrival' },
};

/** The working hours assumed for "their offices" when no particular office is meant. */
export function usualHours(tz: string): OfficeHours {
  return { tz, days: [1, 2, 3, 4, 5], open: '09:00', close: '17:00' };
}

export type CandidateType = 'deadline' | 'overdue_reply' | 'dependency' | 'clash' | 'page_changed' | 'reminder_stale';

export type Candidate = {
  /** One candidate, stable from one check-in to the next: "deadline:dl_abc". */
  id: string;
  /** Candidates of the same kind can be turned off together: "deadline:university-office". */
  kind: string;
  /** The kind in plain words, for the list of what was turned off. */
  kindLabel: string;
  type: CandidateType;
  bucket: 'tonight' | 'can_wait';
  title: string;
  /** One sentence: why this appeared. Written by code from the facts. */
  why: string;
  /** For "can wait": what happens next, e.g. "I will bring it back on August 1." */
  then: string;
  /** The reason as the morning report says it. */
  morning: string;
  tile: string;
  /** Hours until it is too late, when there is a date. Null when there is none. */
  hoursLeft: number | null;
  /** True when their office will not open again before it is due. */
  lastChance: boolean;
  /**
   * A handoff that could be made from this. "complete" means the words say everything the agent
   * needs, so a plan can be drafted ahead. Otherwise the student has to say what to ask.
   */
  handoff: { playbookId: string; goal: string; deadlineId: string | null; complete: boolean } | null;
  /** Where to look when there is nothing to draft: a job's screen, or an outside page. */
  link: { href: string; external: boolean } | null;
  /** Why nothing can be drafted, in plain words. */
  cannotPrepare: string;
};

/** True when their office will not open again before the deadline: tonight is the last chance to ask. */
function closedBeforeDue(now: Date, due: Date, hours: OfficeHours): boolean {
  const closeToday = new Date(now.getTime() + minutesUntilClose(now, hours) * 60_000);
  return nextOpen(new Date(closeToday.getTime() + 60_000), hours) >= due;
}

/** 9 AM in the student's own time on the calendar day before a deadline falls due where it was set. */
export function expectedReminderTime(dueAt: Date, sourceTz: string, homeTz: string): Date {
  const p = zonedParts(dueAt, sourceTz);
  const dayBefore = new Date(Date.UTC(p.year, p.month - 1, p.day - 1));
  return zonedToUtc({ year: dayBefore.getUTCFullYear(), month: dayBefore.getUTCMonth() + 1, day: dayBefore.getUTCDate(), hour: 9, minute: 0 }, homeTz).date;
}

export type StaleReminder = { id: string; title: string; remindAt: Date; expected: Date; due: Date; sourceTz: string; deadlineId: string; playbookId: string | null };

/** Reminders the agent made that no longer sit the day before their deadline, because the deadline moved. */
export async function staleReminders(db: Db, student: StudentRow, now: Date): Promise<StaleReminder[]> {
  const rows = await db.query<{ id: string; title: string; remind_at: Date; deadline_id: string; due_at: Date; source_tz: string; playbook_id: string | null }>(
    `SELECT r.id, r.title, r.remind_at, r.deadline_id, d.due_at, d.source_tz, d.playbook_id
     FROM reminders r JOIN deadlines d ON d.id = r.deadline_id
     WHERE r.student_id = $1 AND r.created_by = 'agent' AND d.due_at > $2 ORDER BY d.due_at, r.id`,
    [student.id, now.toISOString()],
  );
  const out: StaleReminder[] = [];
  for (const r of rows) {
    const due = new Date(r.due_at);
    const expected = expectedReminderTime(due, r.source_tz, student.home_tz);
    const remindAt = new Date(r.remind_at);
    if (Math.abs(remindAt.getTime() - expected.getTime()) >= 60_000) out.push({ id: r.id, title: r.title, remindAt, expected, due, sourceTz: r.source_tz, deadlineId: r.deadline_id, playbookId: r.playbook_id });
  }
  return out;
}

// ---------- 4. Two plans that clash ----------

type Slot = { job: JobRow; date: string; time: string | null; anyTime: boolean; firm: boolean };

function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** A slot the job has taken, read from what the agent noted when it agreed ("August 11, 2 PM"). */
function takenSlot(job: JobRow): Slot | null {
  const text = job.detail.memo?.slot;
  if (!text) return null;
  const day = dayTokens(text).find((d) => /^[a-z]+ \d{1,2}$/.test(d));
  if (!day) return null;
  const [monthName, dayNumber] = day.split(' ');
  const month = MONTH_NAMES.findIndex((m) => m.toLowerCase() === monthName) + 1;
  if (month < 1) return null;
  const base = new Date(job.approved_at ?? job.created_at);
  let year = base.getUTCFullYear();
  if (Date.UTC(year, month - 1, Number(dayNumber) + 1) < base.getTime()) year += 1;
  const date = `${year}-${String(month).padStart(2, '0')}-${String(Number(dayNumber)).padStart(2, '0')}`;
  return { job, date, time: timeTokens(text)[0] ?? null, anyTime: false, firm: true };
}

/** Slots a running job's limits still allow it to take, while nothing is settled. */
function openSlots(job: JobRow): Slot[] {
  if (job.status !== 'running' || job.detail.memo?.slot) return [];
  const out: Slot[] = [];
  for (const o of job.brief?.mayAgree ?? []) {
    const dates = o.dates ?? (o.date ? [o.date] : []);
    const times = [...new Set([o.label, ...o.match].flatMap(timeTokens))];
    for (const date of dates) {
      if (o.anyTime) out.push({ job, date, time: null, anyTime: true, firm: false });
      else for (const time of times) out.push({ job, date, time, anyTime: false, firm: false });
    }
  }
  return out;
}

function overlap(a: Slot, b: Slot): boolean {
  if (a.date !== b.date || !a.time) return false;
  if (b.anyTime) return true;
  return !!b.time && Math.abs(minutesOf(a.time) - minutesOf(b.time)) < 60;
}

function slotInstant(s: Slot, tz: string): Date {
  const [y, m, d] = s.date.split('-').map(Number);
  const [h, min] = (s.time ?? '09:00').split(':').map(Number);
  return zonedToUtc({ year: y, month: m, day: d, hour: h, minute: min }, tz).date;
}

function clashes(jobs: JobRow[], student: StudentRow, now: Date): Candidate[] {
  const active = jobs.filter((j) => j.approved_at && ['running', 'needs_you', 'done'].includes(j.status));
  const taken = active.map(takenSlot).filter((s): s is Slot => !!s);
  const out: Candidate[] = [];
  const seen = new Set<string>();
  const add = (a: Slot, b: Slot, bothFirm: boolean) => {
    const id = `clash:${[a.job.id, b.job.id].sort().join('+')}`;
    const at = slotInstant(a, student.their_tz);
    if (seen.has(id) || at <= now) return;
    seen.add(id);
    const [h, min] = (a.time ?? '09:00').split(':').map(Number);
    const when = `${formatMonthDay(at, student.their_tz)} at ${formatClock(h, min).replace(':00', '')}`;
    const why = bothFirm
      ? `${a.job.title} and ${b.job.title} are both set for ${when}, their time.`
      : `${a.job.title} is set for ${when}, their time, and your limits for ${b.job.title} still allow the same slot.`;
    out.push({
      id,
      kind: 'clash',
      kindLabel: 'Plans that clash',
      type: 'clash',
      bucket: 'tonight',
      title: 'Two plans clash',
      why,
      then: '',
      morning: why,
      tile: TILES[b.job.playbook_id]?.tile ?? 'tile-university',
      hoursLeft: (at.getTime() - now.getTime()) / 3_600_000,
      lastChance: false,
      handoff: null,
      link: { href: `/jobs/${b.job.id}`, external: false },
      cannotPrepare: 'one of them has to move, and that is your call',
    });
  };
  for (let i = 0; i < taken.length; i++) for (let k = i + 1; k < taken.length; k++) if (overlap(taken[i], taken[k]) && taken[k].time) add(taken[i], taken[k], true);
  for (const a of taken) for (const j of active) if (j.id !== a.job.id) for (const b of openSlots(j)) if (overlap(a, b)) add(a, b, false);
  return out;
}

// ---------- Everything together ----------

export async function findCandidates(db: Db, student: StudentRow, now: Date): Promise<Candidate[]> {
  const out: Candidate[] = [];
  const built = new Map(listPlaybooks().map((p) => [p.id, p]));
  const hours = usualHours(student.their_tz);
  const jobs = await db.query<JobRow>('SELECT * FROM jobs WHERE student_id = $1 ORDER BY created_at, id', [student.id]);

  // 3. One job blocking another: "the bank needs a US number".
  const needs = await db.query<{ id: number; needs: string; job_id: string; created_at: Date }>('SELECT id, needs, job_id, created_at FROM dependencies WHERE student_id = $1 ORDER BY id', [student.id]);
  for (const n of needs) {
    const blocked = jobs.find((j) => j.id === n.job_id);
    if (!blocked || blocked.status === 'stopped') continue;
    const need = built.get(blocked.playbook_id)?.mayNeed.find((m) => m.needs === n.needs);
    if (!need) continue;
    // Once the student has approved a job for the thing that was needed, there is nothing left to suggest.
    if (need.playbook && jobs.some((j) => j.playbook_id === need.playbook && j.approved_at && new Date(j.created_at) >= new Date(n.created_at))) continue;
    const target = need.playbook ? built.get(need.playbook) : undefined;
    const name = (TILES[need.playbook ?? '']?.name ?? 'next').toLowerCase();
    out.push({
      id: `dependency:${n.id}`,
      kind: `dependency:${need.id}`,
      kindLabel: `Things another job is waiting on: ${need.needs}`,
      type: 'dependency',
      bucket: 'tonight',
      title: need.suggest,
      why: need.whyTonight || need.why,
      then: '',
      morning: need.why,
      tile: TILES[need.playbook ?? '']?.tile ?? 'tile-phone',
      hoursLeft: null,
      lastChance: false,
      handoff: target ? { playbookId: target.id, goal: `${need.suggest}.`, deadlineId: null, complete: target.channel === 'email' && !target.rules.studentWritesFirst } : null,
      link: null,
      cannotPrepare: target ? '' : `the ${name} playbook isn't built, so I can't draft this one`,
    });
  }

  // 1. Deadlines that need an answer from someone first.
  const deadlines = await db.query<DeadlineRow>('SELECT * FROM deadlines WHERE student_id = $1 AND job_id IS NULL AND due_at > $2 ORDER BY due_at, id', [student.id, now.toISOString()]);
  for (const d of deadlines) {
    if (!d.needs_answer_from) continue;
    const due = new Date(d.due_at);
    const bringBack = new Date(due.getTime() - LEAD_DAYS * 86_400_000);
    const tile = TILES[d.playbook_id ?? '']?.tile ?? 'tile-university';
    const name = TILES[d.playbook_id ?? '']?.name ?? (d.playbook_id ? d.playbook_id.replace(/-/g, ' ') : 'Other');
    const base = { id: `deadline:${d.id}`, kind: `deadline:${d.playbook_id ?? 'other'}`, kindLabel: `Deadlines that need an answer first (${name})`, type: 'deadline' as const, tile, hoursLeft: (due.getTime() - now.getTime()) / 3_600_000 };
    if (now < bringBack) {
      const why = `Due ${formatMonthDay(due, d.source_tz)}.`;
      out.push({ ...base, bucket: 'can_wait', title: d.title, why, then: `I will bring it back on ${formatMonthDay(bringBack, d.source_tz)}.`, morning: why, lastChance: false, handoff: null, link: null, cannotPrepare: '' });
      continue;
    }
    const target = d.playbook_id ? built.get(d.playbook_id) : undefined;
    const when = bothZones(due, { tz: d.source_tz, city: student.their_city }, { tz: student.home_tz, city: 'for you' });
    const last = closedBeforeDue(now, due, hours);
    out.push({
      ...base,
      bucket: 'tonight',
      title: `Ask the ${d.needs_answer_from} about your ${d.title.toLowerCase()}`,
      why: `It is due ${when}, and it needs an answer from them first${last ? ', so tonight is the last chance to ask' : ''}.`,
      then: '',
      morning: `It is due ${when}, and it needs an answer from them first.`,
      lastChance: last,
      // The student has to say what she wants to ask, so this becomes a written handoff, not a finished plan.
      handoff: target ? { playbookId: target.id, goal: `Ask the ${d.needs_answer_from} about my ${d.title.toLowerCase()} deadline.`, deadlineId: d.id, complete: false } : null,
      link: null,
      cannotPrepare: target ? '' : d.playbook_id ? `the ${name.toLowerCase()} playbook isn't built, so I can't draft this one` : "there is no playbook for this kind of question yet, so I can't draft this one",
    });
  }

  // 2. A reply that should have come by now.
  for (const job of jobs) {
    if (job.status !== 'running' || job.channel !== 'email' || !job.approved_at) continue;
    const conv = await db.one<{ id: string; office_hours: OfficeHours | null }>('SELECT id, office_hours FROM conversations WHERE job_id = $1 ORDER BY created_at LIMIT 1', [job.id]);
    if (!conv) continue;
    const messages = await db.query<{ direction: string; kind: string; status: string; at: Date }>('SELECT direction, kind, status, at FROM messages WHERE conversation_id = $1 ORDER BY at, id', [conv.id]);
    const first = messages.find((m) => m.direction === 'out' && m.kind === 'first');
    // A message from an unknown address was set aside and does not count as their answer.
    if (!first || messages.some((m) => m.direction === 'in' && m.status === 'received')) continue;
    const waited = openMinutesBetween(new Date(first.at), now, conv.office_hours ?? hours);
    if (waited < OVERDUE_WORKING_HOURS * 60) continue;
    const followedUp = messages.some((m) => m.direction === 'out' && m.kind === 'follow_up');
    const linked = await db.one<{ due_at: Date }>('SELECT due_at FROM deadlines WHERE job_id = $1 AND due_at > $2 ORDER BY due_at LIMIT 1', [job.id, now.toISOString()]);
    const who = job.detail.who ?? job.title.toLowerCase();
    const why = `They have had ${Math.floor(waited / 60)} working hours to answer${followedUp ? ', and I have already followed up once' : ''}.`;
    out.push({
      id: `overdue:${job.id}`,
      kind: 'overdue',
      kindLabel: 'Replies that are late',
      type: 'overdue_reply',
      bucket: 'tonight',
      title: `No answer yet from the ${who}`,
      why,
      then: '',
      morning: why,
      tile: TILES[job.playbook_id]?.tile ?? 'tile-university',
      hoursLeft: linked ? (new Date(linked.due_at).getTime() - now.getTime()) / 3_600_000 : null,
      lastChance: false,
      handoff: null,
      link: { href: `/jobs/${job.id}`, external: false },
      cannotPrepare: 'have a look and decide whether to try another way',
    });
  }

  // 4. Two plans that clash.
  out.push(...clashes(jobs, student, now));

  // 5. An official page the student follows that has changed and has not been read since.
  const pages = await db.query<{ id: string; title: string; url: string; playbook_id: string | null; changed_at: Date }>(
    'SELECT id, title, url, playbook_id, changed_at FROM followed_pages WHERE student_id = $1 AND changed_at IS NOT NULL AND (seen_at IS NULL OR seen_at < changed_at) ORDER BY changed_at, id',
    [student.id],
  );
  for (const p of pages) {
    const why = `A page you follow was updated on ${formatMonthDay(new Date(p.changed_at), student.home_tz)}, so read it before you rely on it.`;
    out.push({
      id: `page:${p.id}`,
      kind: 'page',
      kindLabel: 'Official pages that changed',
      type: 'page_changed',
      bucket: 'tonight',
      title: `This page changed: ${p.title}`,
      why,
      then: '',
      morning: why,
      tile: TILES[p.playbook_id ?? '']?.tile ?? 'tile-university',
      hoursLeft: null,
      lastChance: false,
      handoff: null,
      link: { href: p.url, external: true },
      cannotPrepare: 'this one is for you to read',
    });
  }

  // A reminder that fell behind its deadline. In "Small things" the agent moves it itself at the next check-in.
  if (student.proactive_mode === 'suggest') {
    for (const r of await staleReminders(db, student, now)) {
      const why = `It is still set for ${formatWeekday(r.remindAt, student.home_tz)}, although your deadline is now ${formatLongDay(r.due, r.sourceTz)}.`;
      out.push({
        id: `reminder:${r.id}`,
        kind: 'reminder',
        kindLabel: 'Reminders that fell behind a deadline',
        type: 'reminder_stale',
        bucket: 'can_wait',
        title: r.title,
        why,
        then: 'Pick "Small things" below and I will keep reminders in step myself.',
        morning: why,
        tile: TILES[r.playbookId ?? '']?.tile ?? 'tile-university',
        hoursLeft: null,
        lastChance: false,
        handoff: null,
        link: null,
        cannotPrepare: '',
      });
    }
  }

  return out;
}
