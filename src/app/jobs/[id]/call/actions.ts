'use server';

import { revalidatePath } from 'next/cache';
import { mutate } from '@/server/app';
import { recordCallAnswer, type SaveResult } from '@/server/calls';
import { ownJob } from '@/server/views';

/** Saves what they said on the phone. Nothing is sent to anyone. */
export async function saveCallAnswerAction(jobId: string, text: string): Promise<SaveResult> {
  try {
    const result = await mutate(async (a): Promise<SaveResult> => {
      const job = await ownJob(a, String(jobId));
      if (!job) return { ok: false, error: 'That job was not found.' };
      return recordCallAnswer(a.ctx, job, String(text ?? ''));
    });
    if (result.ok) revalidatePath('/', 'layout');
    return result;
  } catch {
    return { ok: false, error: 'Something went wrong, so nothing was saved.' };
  }
}
