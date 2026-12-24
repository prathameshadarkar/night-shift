'use server';

// Everything a student can do from the screens. Each action changes data through
// the same engine functions the tests use, one at a time.
import { revalidatePath } from 'next/cache';
import { app, mutate, nextTimeOfDay } from '@/server/app';
import { allowAgain, approveBrief, createJob, guessPlaybook, HandoffError, prepareHandoff, stopEverything, stopJob, studentChangesPlan, studentReplies, takeOver } from '@/server/engine/handoff';
import { newId } from '@/server/engine/store';
import { describeVerdict } from '@/core/policy/checker';
import { getPlaybook, listPlaybooks } from '@/server/playbooks';
import { dismissSuggestion, lookAhead, turnBackOn } from '@/server/proactive';
import { syncReminders, unprepareAll } from '@/server/proactive/checkin';
import { ownJob } from '@/server/views';

export type Result = { ok: true; go?: string } | { ok: false; error: string };

function fail(e: unknown): Result {
  return { ok: false, error: e instanceof HandoffError ? e.message : 'Something went wrong, so nothing was changed and nothing was sent.' };
}

function refresh(): void {
  revalidatePath('/', 'layout');
}

function knownPlaybook(id: string | null): string | null {
  return id && listPlaybooks().some((p) => p.id === id) ? id : null;
}

export async function prepareAction(goal: string, picked: string | null): Promise<{ playbookId: string | null; question: { id: string; text: string; yes: string; no: string } | null }> {
  const text = String(goal ?? '').slice(0, 2000);
  const playbookId = knownPlaybook(picked) ?? guessPlaybook(text, listPlaybooks());
  if (!playbookId || !text.trim() || getPlaybook(playbookId).channel !== 'email') return { playbookId, question: null };
  const a = await app();
  const out = await prepareHandoff(a.ctx, { studentId: a.student.id, goal: text, playbookId });
  return { playbookId, question: out.question };
}

export async function makePlanAction(input: { goal: string; playbookId: string | null; answers: Record<string, string>; deadlineId?: string | null }): Promise<Result> {
  try {
    const goal = String(input.goal ?? '');
    const playbookId = knownPlaybook(input.playbookId) ?? guessPlaybook(goal, listPlaybooks());
    if (!goal.trim()) throw new HandoffError('Say or type what you want handled first.');
    if (!playbookId) throw new HandoffError('Pick what this is about, so I know who to write to.');
    if (getPlaybook(playbookId).channel === 'link') {
      const where = playbookId === 'roommates' ? '/roommates/new' : `/friends/new?playbook=${playbookId}`;
      return { ok: true, go: `${where}${where.includes('?') ? '&' : '?'}goal=${encodeURIComponent(goal.slice(0, 500))}` };
    }
    const answers: Record<string, 'yes' | 'no'> = {};
    for (const [k, v] of Object.entries(input.answers ?? {})) if (v === 'yes' || v === 'no') answers[k.slice(0, 40)] = v;
    const deadlineId = input.deadlineId && /^[A-Za-z0-9_-]{1,64}$/.test(input.deadlineId) ? input.deadlineId : undefined;
    const id = await mutate((a) => createJob(a.ctx, { studentId: a.student.id, playbookId, goal, answers, deadlineId }));
    refresh();
    return { ok: true, go: `/jobs/${id}/plan` };
  } catch (e) {
    return fail(e);
  }
}

export async function changePlanAction(jobId: string, edits: { stepId: string; branches: { on: string; then: string }[] }[]): Promise<Result> {
  try {
    await mutate(async (a) => {
      const job = await ownJob(a, jobId);
      if (!job) throw new HandoffError('That job was not found.');
      const clean = (Array.isArray(edits) ? edits : []).slice(0, 20).map((e) => ({ stepId: String(e.stepId), branches: (e.branches ?? []).slice(0, 8).map((b) => ({ on: String(b.on), then: String(b.then) })) }));
      await studentChangesPlan(a.ctx, job.id, clean);
    });
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function approveAction(jobId: string, choice: { share: string[]; agree: string[]; wake: string[]; firstMessage: string }): Promise<Result> {
  try {
    await mutate(async (a) => {
      const job = await ownJob(a, jobId);
      if (!job) throw new HandoffError('That job was not found.');
      const list = (x: unknown) => (Array.isArray(x) ? x.map(String).slice(0, 50) : []);
      await allowAgain(a.ctx);
      await approveBrief(a.ctx, job.id, { share: list(choice.share), agree: list(choice.agree), wake: list(choice.wake), firstMessage: String(choice.firstMessage ?? '') });
    });
    refresh();
    return { ok: true, go: '/tonight' };
  } catch (e) {
    return fail(e);
  }
}

export async function stopEverythingAction(): Promise<Result> {
  try {
    await mutate((a) => stopEverything(a.ctx, a.student.id));
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function turnBackOnAction(): Promise<Result> {
  try {
    await mutate((a) => allowAgain(a.ctx));
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function stopJobAction(jobId: string): Promise<Result> {
  try {
    await mutate(async (a) => {
      const job = await ownJob(a, jobId);
      if (!job) throw new HandoffError('That job was not found.');
      await stopJob(a.ctx, job.id);
    });
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function takeOverAction(jobId: string): Promise<Result> {
  try {
    await mutate(async (a) => {
      const job = await ownJob(a, jobId);
      if (!job) throw new HandoffError('That job was not found.');
      await takeOver(a.ctx, job.id);
    });
    refresh();
    return { ok: true, go: `/jobs/${jobId}/conversation?reply=1` };
  } catch (e) {
    return fail(e);
  }
}

export async function replyAction(jobId: string, body: string, itemId: string | null): Promise<Result> {
  try {
    const result = await mutate(async (a) => {
      const job = await ownJob(a, jobId);
      if (!job) throw new HandoffError('That job was not found.');
      return studentReplies(a.ctx, job.id, String(body ?? ''), itemId && /^[A-Za-z0-9_-]{1,64}$/.test(itemId) ? itemId : undefined);
    });
    if (!result.sent) return { ok: false, error: `Not sent. ${describeVerdict(result.verdict)}` };
    refresh();
    return { ok: true, go: `/jobs/${jobId}/conversation` };
  } catch (e) {
    return fail(e);
  }
}

export async function decideLaterAction(itemId: string): Promise<Result> {
  try {
    await mutate(async (a) => {
      await a.db.query(
        `UPDATE items SET status = 'later' WHERE id = $1 AND status = 'open' AND job_id IN (SELECT id FROM jobs WHERE student_id = $2)`,
        [String(itemId), a.student.id],
      );
    });
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function bringBackAction(itemId: string): Promise<Result> {
  try {
    await mutate(async (a) => {
      await a.db.query(`UPDATE items SET status = 'open' WHERE id = $1 AND status = 'later' AND job_id IN (SELECT id FROM jobs WHERE student_id = $2)`, [String(itemId), a.student.id]);
    });
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** "Remind me at 9 PM": a reminder at the next check-in. The agent does nothing else until then. */
export async function remindAtCheckInAction(kind: string): Promise<Result> {
  try {
    await mutate(async (a) => {
      const ahead = await lookAhead(a.db, a.student, a.now);
      const s = ahead.tonight.find((x) => x.kind === kind);
      if (!s) throw new HandoffError('That suggestion is no longer there.');
      const at = nextTimeOfDay(a.now, a.student.home_tz, a.student.checkin_time);
      const about = `suggestion:${s.kind}`;
      const exists = await a.db.one('SELECT id FROM reminders WHERE student_id = $1 AND about = $2 AND remind_at = $3', [a.student.id, about, at.toISOString()]);
      if (!exists) await a.db.query('INSERT INTO reminders (id, student_id, title, remind_at, about, created_by, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)', [newId('rem'), a.student.id, s.title, at.toISOString(), about, 'student', a.now.toISOString()]);
    });
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** "Not now" and "Not tonight". Turning down the same kind of suggestion twice stops that kind. */
export async function notNowAction(kinds: string[], how: 'dismissed' | 'snoozed'): Promise<Result> {
  try {
    await mutate(async (a) => {
      const ahead = await lookAhead(a.db, a.student, a.now);
      for (const s of ahead.tonight.filter((x) => kinds.includes(x.kind))) await dismissSuggestion(a.db, a.student, s, a.now, how);
    });
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function setModeAction(mode: string): Promise<Result> {
  try {
    if (!['wait', 'suggest', 'small'].includes(mode)) throw new HandoffError('Pick one of the three settings.');
    await mutate(async (a) => {
      await a.db.query('UPDATE students SET proactive_mode = $2 WHERE id = $1', [a.student.id, mode]);
      const student = { ...a.student, proactive_mode: mode as 'wait' | 'suggest' | 'small' };
      // "Wait for me" prepares nothing, so drafts it made ahead (never approved) are taken away again.
      if (mode === 'wait') await unprepareAll(a.db, student.id);
      // "Small things" keeps its own reminders in step, starting now.
      if (mode === 'small') await syncReminders(a.db, student, a.now);
    });
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Switches a kind of suggestion back on after the student turned it down twice. */
export async function suggestAgainAction(kind: string): Promise<Result> {
  try {
    await mutate((a) => turnBackOn(a.db, a.student, String(kind).slice(0, 120)));
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
