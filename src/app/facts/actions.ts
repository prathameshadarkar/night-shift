'use server';

// What the "My facts and limits" screen can change: saved facts, the student's own
// settings, and deleting everything. Each change runs one at a time.
import { revalidatePath } from 'next/cache';
import { mutate } from '@/server/app';
import { addFact, deleteEverything, deleteFact, describeDeleted, editFact, saveSettings, type FactInput, type SettingsInput } from '@/server/facts';

export type FactsResult = { ok: true; message: string } | { ok: false; message: string };

const KEY = /^[a-z0-9_]{1,64}$/;

function clean(input: FactInput): FactInput {
  return { label: String(input?.label ?? '').slice(0, 200), value: String(input?.value ?? '').slice(0, 1000), kind: String(input?.kind ?? '') };
}

export async function addFactAction(input: FactInput): Promise<FactsResult> {
  const r = await mutate((a) => addFact(a.db, a.student.id, clean(input), a.now));
  if (!r.ok) return r;
  revalidatePath('/facts');
  return { ok: true, message: `Saved "${r.value.label}".` };
}

export async function editFactAction(key: string, input: FactInput): Promise<FactsResult> {
  if (!KEY.test(String(key))) return { ok: false, message: 'That fact is no longer saved.' };
  const r = await mutate((a) => editFact(a.db, a.student.id, key, clean(input), a.now));
  if (!r.ok) return r;
  revalidatePath('/facts');
  return { ok: true, message: `Changed "${r.value.label}".` };
}

export async function deleteFactAction(key: string): Promise<FactsResult> {
  if (!KEY.test(String(key))) return { ok: false, message: 'That fact is no longer saved.' };
  const gone = await mutate((a) => deleteFact(a.db, a.student.id, key));
  revalidatePath('/facts');
  return gone ? { ok: true, message: 'Deleted. I no longer have it.' } : { ok: false, message: 'That fact was already gone.' };
}

export async function saveSettingsAction(input: SettingsInput): Promise<FactsResult> {
  const text = (v: unknown) => String(v ?? '').slice(0, 100);
  const r = await mutate((a) =>
    saveSettings(a.db, a.student.id, {
      firstName: text(input?.firstName),
      pronoun: text(input?.pronoun),
      homeCity: text(input?.homeCity),
      homeTz: text(input?.homeTz),
      theirCity: text(input?.theirCity),
      theirTz: text(input?.theirTz),
      wakeTime: text(input?.wakeTime),
      checkinTime: text(input?.checkinTime),
    }),
  );
  if (!r.ok) return r;
  // Names, times and time zones show on every screen.
  revalidatePath('/', 'layout');
  return { ok: true, message: 'Saved. Every screen and every new message uses this from now on.' };
}

/** Deletes everything the app holds about the student. Only runs when the student has confirmed. */
export async function deleteEverythingAction(confirmed: boolean): Promise<FactsResult> {
  if (confirmed !== true) return { ok: false, message: 'Nothing was deleted.' };
  const deleted = await mutate((a) => deleteEverything(a.db, a.student.id));
  revalidatePath('/', 'layout');
  return { ok: true, message: describeDeleted(deleted) };
}
