'use server';

// What the Deadlines screen can do. Reading an email saves nothing. A deadline is
// saved only by saveDeadlineAction, which the student triggers from a card that
// shows the sentence the date came from.
import { revalidatePath } from 'next/cache';
import type { Found } from '@/adapters/deadlines';
import type { Answers } from '@/core/deadlines';
import { mutate } from '@/server/app';
import { askableOffices, changeDeadlineDate, confirmDeadline, DeadlineError, deadlineReader, deleteDeadline, findDeadlines, moveReminderToMatch } from '@/server/deadlines';
import { guessPlaybook } from '@/server/engine/handoff';
import { listPlaybooks } from '@/server/playbooks';

export type FindResult = { ok: true; found: Found[]; office: string | null } | { ok: false; error: string };
export type SaveResult = { ok: true; reminderMoved?: boolean } | { ok: false; error: string };

function fail(e: unknown): { ok: false; error: string } {
  return { ok: false, error: e instanceof DeadlineError ? e.message : 'Something went wrong, so nothing was saved.' };
}

/** Reads the pasted email. Nothing is saved. */
export async function findDeadlinesAction(email: string): Promise<FindResult> {
  try {
    const text = String(email ?? '');
    // mutate() also records what a real model call cost. The stand-in costs nothing.
    const found = await mutate((a) => findDeadlines(deadlineReader(a.ctx.model), text));
    const guess = guessPlaybook(text, listPlaybooks());
    const office = askableOffices().find((o) => o.id === guess)?.id ?? null;
    return { ok: true, found, office };
  } catch (e) {
    return fail(e);
  }
}

/** Saves one deadline the student has confirmed. Checked again on the server against the email. */
export async function saveDeadlineAction(input: { email: string; found: Found; answers: Answers; title: string; playbookId: string | null }): Promise<SaveResult> {
  try {
    await mutate((a) =>
      confirmDeadline(a.db, a.student, {
        email: String(input?.email ?? ''),
        found: input?.found,
        answers: (input?.answers ?? {}) as Answers,
        title: String(input?.title ?? ''),
        playbookId: input?.playbookId ? String(input.playbookId) : null,
        now: a.now,
      }),
    );
    revalidatePath('/', 'layout');
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function changeDateAction(id: string, date: string, time: string): Promise<SaveResult> {
  try {
    const r = await mutate((a) => changeDeadlineDate(a.db, a.student, String(id), { date: String(date), time: String(time) }, a.now));
    revalidatePath('/', 'layout');
    return { ok: true, reminderMoved: r.reminderMoved };
  } catch (e) {
    return fail(e);
  }
}

export async function moveReminderAction(id: string): Promise<SaveResult> {
  try {
    await mutate((a) => moveReminderToMatch(a.db, a.student, String(id)));
    revalidatePath('/', 'layout');
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteDeadlineAction(id: string): Promise<SaveResult> {
  try {
    await mutate((a) => deleteDeadline(a.db, a.student, String(id)));
    revalidatePath('/', 'layout');
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
