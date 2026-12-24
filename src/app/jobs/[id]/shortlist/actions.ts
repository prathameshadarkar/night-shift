'use server';

// What the student can do on the shortlist: offer a call, and answer a question
// the assistant saved. Both change data, so they run one at a time.
import { redirect } from 'next/navigation';
import { mutate } from '@/server/app';
import { answerSavedQuestion, LinkError, offerCall } from '@/server/links/engine';

function back(jobId: string, query = ''): string {
  return `/jobs/${encodeURIComponent(jobId)}/shortlist${query}`;
}

export async function offerCallAction(jobId: string, visitorId: string): Promise<void> {
  let query = '';
  try {
    await mutate((a) => offerCall(a.ctx, jobId, visitorId));
  } catch (err) {
    if (!(err instanceof LinkError)) throw err;
    query = `?e=${err.code}`;
  }
  redirect(back(jobId, query));
}

export async function answerSavedAction(jobId: string, questionId: string, form: FormData): Promise<void> {
  let query = '';
  try {
    const body = form.get('answer');
    const result = await mutate((a) => answerSavedQuestion(a.ctx, jobId, questionId, typeof body === 'string' ? body : ''));
    if (!result.sent) query = result.verdict.violations.some((v) => v.code === 'LOCKED_DATA') ? '?e=locked' : '?e=not_sent';
  } catch (err) {
    if (!(err instanceof LinkError)) throw err;
    query = `?e=${err.code}`;
  }
  redirect(back(jobId, query));
}
