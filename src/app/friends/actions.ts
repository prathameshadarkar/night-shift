'use server';

// What the student can do for a plan with friends: make the link, switch it off,
// send her private details to the friend who was chosen, and answer a question the
// assistant saved. Everything changes data, so each runs one at a time.
import { redirect } from 'next/navigation';
import { mutate } from '@/server/app';
import { findJob } from '@/server/engine/store';
import { createFriendsJob, FriendsError, friendsSetupView, resumeSettling, sendPrivateFact } from '@/server/friends/engine';
import { answerSavedQuestion, LinkError, setLinkDisabled } from '@/server/links/engine';

function text(form: FormData, name: string): string {
  const v = form.get(name);
  return typeof v === 'string' ? v : '';
}

/** Only a playbook id made of plain letters travels in an address. */
function cleanId(id: string): string {
  return /^[a-z0-9-]{1,40}$/.test(id) ? id : '';
}

function setupPath(playbookId: string, query = ''): string {
  return `/friends/new?playbook=${encodeURIComponent(cleanId(playbookId))}${query}`;
}

function resultPath(jobId: string, query = ''): string {
  return `/friends/${encodeURIComponent(jobId)}${query}`;
}

export async function makeFriendsLinkAction(playbookId: string, form: FormData): Promise<void> {
  const goal = text(form, 'goal');
  const share = form.getAll('share').filter((v): v is string => typeof v === 'string');
  let query = '';
  try {
    await mutate(async (a) => {
      const view = await friendsSetupView(a.db, a.student.id, cleanId(playbookId), a.now);
      if (!view) throw new FriendsError('not_found', 'That kind of job does not run on a friends link.');
      // Only the facts this screen offered can be typed here, each under its own fixed label.
      const offered = [...view.shareable, ...(view.privateFact ? [view.privateFact] : [])];
      const facts = offered.filter((f) => !f.value).map((f) => ({ key: f.key, label: f.label, value: text(form, `fact_${f.key}`) }));
      const typed = new Set(facts.filter((f) => f.value.trim()).map((f) => f.key));
      await createFriendsJob(a.ctx, {
        studentId: a.student.id,
        playbookId: view.playbookId,
        goal,
        // A fact she typed just now is one she means friends to hear, unless it is the private one.
        share: [...share, ...view.shareable.filter((f) => typed.has(f.key)).map((f) => f.key)],
        decide: text(form, 'decide') !== 'no',
        facts,
      });
    });
  } catch (err) {
    if (!(err instanceof FriendsError)) throw err;
    query = `&e=${err.code}${goal.trim() ? `&goal=${encodeURIComponent(goal.slice(0, 500))}` : ''}`;
  }
  redirect(setupPath(playbookId, query));
}

export async function switchFriendsLinkAction(playbookId: string, jobId: string, off: boolean): Promise<void> {
  await mutate(async (a) => {
    const job = await findJob(a.db, jobId);
    if (!job || job.student_id !== a.student.id) return;
    await setLinkDisabled(a.ctx, jobId, off);
  });
  redirect(setupPath(playbookId));
}

/** She presses the button herself. This is the only way her private details ever leave. */
export async function sendPrivateFactAction(jobId: string): Promise<void> {
  let query = '';
  try {
    const result = await mutate(async (a) => {
      const job = await findJob(a.db, jobId);
      if (!job || job.student_id !== a.student.id) throw new FriendsError('not_found', 'That job was not found.');
      return sendPrivateFact(a.ctx, jobId);
    });
    if (!result.sent && !result.duplicate) query = '?e=not_sent';
  } catch (err) {
    if (!(err instanceof FriendsError)) throw err;
    query = `?e=${err.code}`;
  }
  redirect(resultPath(jobId, query));
}

/** After the agent stopped choosing for the night, she asks it to choose again from who says yes now. */
export async function settleAgainAction(jobId: string): Promise<void> {
  await mutate(async (a) => {
    const job = await findJob(a.db, jobId);
    if (!job || job.student_id !== a.student.id) return;
    await resumeSettling(a.ctx, jobId);
  });
  redirect(resultPath(jobId));
}

export async function answerFriendAction(jobId: string, questionId: string, form: FormData): Promise<void> {
  let query = '';
  try {
    const result = await mutate(async (a) => {
      const job = await findJob(a.db, jobId);
      if (!job || job.student_id !== a.student.id) throw new LinkError('not_found', 'That is no longer open.');
      return answerSavedQuestion(a.ctx, jobId, questionId, text(form, 'answer'));
    });
    if (!result.sent) query = result.verdict.violations.some((v) => v.code === 'LOCKED_DATA') ? '?e=locked' : '?e=not_sent';
  } catch (err) {
    if (!(err instanceof LinkError)) throw err;
    query = `?e=${err.code}`;
  }
  redirect(resultPath(jobId, query));
}
