'use server';

// What the visa reminders screen can change: which consulate is followed, the ticks on
// the checklist, the student's own dates, and playing the next example update.
// Nothing here goes to any website. No visa booking site is ever touched.
import { revalidatePath } from 'next/cache';
import { mutate } from '@/server/app';
import { SAMPLE_VISA_TYPES } from '@/server/visa/data';
import { addDate, checkDate, removeDate, type DateInput } from '@/server/visa/dates';
import { playNextExample, setStep } from '@/server/visa/view';
import { chooseConsulate } from '@/server/visa/waittimes';

export type VisaResult = { ok: true; message: string } | { ok: false; message: string };

export async function chooseConsulateAction(consulateId: string, visaType: string): Promise<VisaResult> {
  const r = await mutate((a) =>
    chooseConsulate(
      a.db,
      a.student.id,
      String(consulateId ?? '').slice(0, 40),
      String(visaType ?? '').slice(0, 10),
      a.now,
      SAMPLE_VISA_TYPES.map((t) => t.id),
    ),
  );
  if (!r.ok) return r;
  revalidatePath('/visa');
  return { ok: true, message: 'Saved.' };
}

export async function setStepAction(stepId: string, done: boolean): Promise<VisaResult> {
  const ok = await mutate((a) => setStep(a.db, a.student.id, String(stepId ?? '').slice(0, 20), done === true, a.now));
  revalidatePath('/visa');
  return ok ? { ok: true, message: done ? 'Ticked.' : 'Unticked.' } : { ok: false, message: 'That step is not on the list.' };
}

export async function addDateAction(input: DateInput): Promise<VisaResult> {
  const text = (v: unknown, max: number) => String(v ?? '').slice(0, max);
  const r = await mutate(async (a) => {
    const checked = checkDate({ kind: text(input?.kind, 20), date: text(input?.date, 10), time: text(input?.time, 5), zone: text(input?.zone, 5), note: text(input?.note, 200) }, a.student);
    if (!checked.ok) return checked;
    await addDate(a.db, a.student.id, checked.value, a.now);
    return { ok: true as const, warning: checked.value.warning };
  });
  if (!r.ok) return r;
  revalidatePath('/visa');
  return { ok: true, message: r.warning ? `Saved. ${r.warning}` : 'Saved.' };
}

export async function removeDateAction(id: string): Promise<VisaResult> {
  if (!/^[a-z0-9_]{1,40}$/.test(String(id))) return { ok: false, message: 'That date is no longer saved.' };
  const gone = await mutate((a) => removeDate(a.db, a.student.id, id));
  revalidatePath('/visa');
  return gone ? { ok: true, message: 'Removed.' } : { ok: false, message: 'That date was already gone.' };
}

/** Plays the next of the six invented monthly updates through the real comparing code. */
export async function playNextExampleAction(): Promise<VisaResult> {
  const r = await mutate((a) => playNextExample(a.db, a.student.id, a.now));
  revalidatePath('/visa');
  const which = `Example update ${r.played} of 6`;
  switch (r.status) {
    case 'no_watch':
      return { ok: false, message: 'Pick a consulate first.' };
    case 'stopped':
      return { ok: false, message: 'Alerts are stopped, so nothing was compared.' };
    case 'layout_changed':
      return { ok: false, message: 'The update did not look the way I expected. I stopped alerts and left a note for the developer instead of guessing.' };
    case 'load_failed':
      return { ok: false, message: 'The update could not be loaded, so there is no alert.' };
    case 'baseline':
      return { ok: true, message: `${which}: the first one I have read. There is nothing to compare it with yet, so there is no alert.` };
    case 'no_change':
      return { ok: true, message: `${which}: nothing changed, so there is no alert.` };
    case 'alerted':
      return { ok: true, message: `${which}: ${r.alerts.length} change${r.alerts.length === 1 ? '' : 's'}, listed above.` };
    default:
      return { ok: true, message: 'All six example updates have been played.' };
  }
}
