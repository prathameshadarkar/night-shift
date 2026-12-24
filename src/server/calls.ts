// When email isn't possible. Phone carriers and utilities often only take calls.
// The agent doesn't pretend. For a playbook with a "noEmail" part it gives the student:
// the best time to call that suits both time zones, a short script, what to have ready,
// and a place to save the answer, which marks that step of the plan as done.
//
// Everything here is plain code. Nothing is sent to anyone.
import { applyPlanChange } from '@/core/plan';
import { findLockedData } from '@/core/policy/patterns';
import { formatTime, formatTimeShort, formatWeekday, isOpen, WEEKDAY_NAMES, zonedParts, type OfficeHours } from '@/core/time';
import type { App } from './app';
import { addLog, latestPlan, listLog, savePlanVersion, type Ctx, type JobRow, type StudentRow } from './engine/store';
import { getPlaybook } from './playbooks';
import { ownJob } from './views';

/** The student is taken to be reachable from their wake-up time until 10:30 PM, their own time. */
const LATEST_CALL_MINUTE = 22 * 60 + 30;
const STEP_MS = 15 * 60_000;

function awake(at: Date, student: Pick<StudentRow, 'home_tz' | 'wake_time'>): boolean {
  const p = zonedParts(at, student.home_tz);
  const [h, m] = student.wake_time.split(':').map(Number);
  const minute = p.hour * 60 + p.minute;
  return minute >= h * 60 + m && minute < LATEST_CALL_MINUTE;
}

/**
 * The next stretch of time when their phone line is open and the student is awake.
 * Looks up to eight days ahead in quarter-hour steps, so weekends, daylight saving
 * and half-hour time zones all come out right. Null when there is no such time.
 */
export function bestCallTime(now: Date, student: Pick<StudentRow, 'home_tz' | 'wake_time'>, hours: OfficeHours): { start: Date; end: Date } | null {
  const limit = now.getTime() + 8 * 86_400_000;
  let t = Math.ceil((now.getTime() + 60_000) / STEP_MS) * STEP_MS;
  const good = (ms: number) => isOpen(new Date(ms), hours) && awake(new Date(ms), student);
  while (t < limit && !good(t)) t += STEP_MS;
  if (t >= limit) return null;
  let end = t;
  while (end < limit && good(end)) end += STEP_MS;
  return { start: new Date(t), end: new Date(end) };
}

function daysText(days: number[]): string {
  const sorted = [...new Set(days)].sort((a, b) => a - b);
  if (sorted.join(',') === '1,2,3,4,5') return 'Monday to Friday';
  if (sorted.length === 7) return 'Every day';
  return sorted.map((d) => WEEKDAY_NAMES[d]).join(', ');
}

function clock(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  return m === 0 ? `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}` : `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

export type CallView = {
  job: { id: string; title: string };
  /** Who to call, in everyday words. */
  who: string;
  why: string;
  script: string[];
  haveReady: string[];
  /** Null when their phone hours are not known. */
  best: { when: string; their: string; until: string } | null;
  hoursLine: string;
  answers: { at: string; text: string }[];
  /** True once the student has saved an answer and the plan step is ticked. */
  done: boolean;
};

/** Where the job screen links to, for a job whose playbook has a part that can't be done by email. */
export async function callLink(a: App, jobId: string): Promise<{ href: string; note: string; label: string } | null> {
  const job = await ownJob(a, jobId);
  if (!job) return null;
  const part = getPlaybook(job.playbook_id).noEmail;
  if (!part) return null;
  return { href: `/jobs/${job.id}/call`, note: part.why, label: 'See the call plan' };
}

export async function callView(a: App, jobId: string): Promise<CallView | null> {
  const job = await ownJob(a, jobId);
  if (!job) return null;
  const part = getPlaybook(job.playbook_id).noEmail;
  if (!part) return null;
  const s = a.student;
  let best: CallView['best'] = null;
  let hoursLine = 'I do not know when their phone line is open. Check their website before you call.';
  if (part.hours) {
    const hours: OfficeHours = { tz: s.their_tz, days: part.hours.days, open: part.hours.open, close: part.hours.close };
    hoursLine = `Their phone line: ${daysText(part.hours.days)}, ${clock(part.hours.open)} to ${clock(part.hours.close)}, ${s.their_city} time${part.sampleHours ? ' (sample hours)' : ''}.`;
    const slot = bestCallTime(a.now, s, hours);
    if (slot) {
      const soon = slot.start.getTime() - a.now.getTime() <= 20 * 60_000;
      best = {
        when: soon ? `Now, until ${formatTimeShort(slot.end, s.home_tz)} your time` : `${formatWeekday(slot.start, s.home_tz)} at ${formatTimeShort(slot.start, s.home_tz)} your time`,
        their: `That is ${formatWeekday(slot.start, s.their_tz)} ${formatTimeShort(slot.start, s.their_tz)} for them.`,
        until: soon ? 'After that it is too late in your evening.' : `The window stays open until ${formatTimeShort(slot.end, s.home_tz)} your time.`,
      };
    }
  }
  const log = await listLog(a.db, job.id);
  const answers = log.filter((l) => l.step === 'student' && l.data?.call === true).map((l) => ({ at: `${formatWeekday(new Date(l.at), s.home_tz)} ${formatTime(new Date(l.at), s.home_tz)}`, text: l.note }));
  const plan = await latestPlan(a.db, job.id);
  return {
    job: { id: job.id, title: job.title },
    who: part.who ?? 'them',
    why: part.why,
    script: part.script,
    haveReady: part.haveReady,
    best,
    hoursLine,
    answers,
    done: plan.steps.some((step) => step.id === 'call' && step.status === 'done'),
  };
}

export type SaveResult = { ok: true } | { ok: false; error: string };

/**
 * Saves what the other side said on the phone, in the student's words. It goes into the decision
 * log, and the plan's "call" step is marked done in a new plan version with the reason.
 * Card, bank and ID numbers are refused: the app does not store those.
 */
export async function recordCallAnswer(ctx: Ctx, job: JobRow, text: string): Promise<SaveResult> {
  const clean = String(text ?? '')
    .replace(/\r/g, '')
    .trim();
  if (!clean) return { ok: false, error: 'Type or paste what they said first.' };
  if (clean.length > 2000) return { ok: false, error: 'That is too long. Keep it to the main points.' };
  if (!getPlaybook(job.playbook_id).noEmail) return { ok: false, error: 'This job has no call to make.' };
  const locked = findLockedData(clean);
  if (locked.length > 0) return { ok: false, error: `That looks like it contains ${locked[0].label}. Leave it out: I never store card, bank or ID numbers.` };
  const now = ctx.clock.now();
  await ctx.db.tx(async (db) => {
    await addLog(db, { jobId: job.id, at: now, step: 'student', title: 'You called and saved their answer', note: clean, data: { call: true } });
    const plan = await latestPlan(db, job.id);
    const step = plan.steps.find((s) => s.id === 'call');
    if (step && step.status !== 'done') {
      const next = applyPlanChange(plan, { reason: 'You called them and saved what they said.', explain: '', doneStepIds: ['call'], dropStepIds: [], dropBranches: [], addSteps: [] });
      await savePlanVersion(db, job.id, next, now);
    }
  });
  return { ok: true };
}
