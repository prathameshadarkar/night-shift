'use server';

// Making the roommate link, and its off switch.
import { redirect } from 'next/navigation';
import type { Weight } from '@/core/roommates/compare';
import { findProtected } from '@/core/roommates/protected';
import { mutate } from '@/server/app';
import { createRoommateJob, LinkError, setLinkDisabled, type PrefChoice } from '@/server/links/engine';
import { getPlaybook } from '@/server/playbooks';

const WEIGHTS: Weight[] = ['must', 'nice', 'dont_mind'];

export async function makeLinkAction(form: FormData): Promise<void> {
  const text = (name: string) => {
    const v = form.get(name);
    return typeof v === 'string' ? v : '';
  };
  const goal = text('goal');
  const questions = getPlaybook('roommates').link?.questions ?? [];
  const choices: PrefChoice[] = questions.map((q) => {
    const weight = text(`weight_${q.id}`) as Weight;
    return { questionId: q.id, prefId: text(`pref_${q.id}`), weight: WEIGHTS.includes(weight) ? weight : q.startWeight };
  });
  const share = form.getAll('share').filter((v): v is string => typeof v === 'string');
  let query = '';
  try {
    await mutate((a) => createRoommateJob(a.ctx, { studentId: a.student.id, goal, choices, share, household: text('household') || null }));
  } catch (err) {
    if (!(err instanceof LinkError)) throw err;
    // The refusal is a fixed sentence. Only the name of the category travels in the address.
    query = err.code === 'protected' ? `?e=protected&by=${encodeURIComponent(findProtected(goal)[0]?.category ?? '')}` : `?e=${err.code}`;
  }
  redirect(`/roommates/new${query}`);
}

export async function switchLinkAction(jobId: string, off: boolean): Promise<void> {
  await mutate((a) => setLinkDisabled(a.ctx, jobId, off));
  redirect('/roommates/new');
}
