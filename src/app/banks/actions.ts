'use server';

// What the bank finder screen can change: which sample area is shown, and adding a
// student report. An address is refused and never stored.
import { revalidatePath } from 'next/cache';
import { app, mutate } from '@/server/app';
import { directoryFor, locate } from '@/server/banks/directory';
import { addReport, validateReport } from '@/server/banks/reports';
import { ADDRESS_REFUSAL, looksLikeStreetAddress } from '@/server/banks/rules';

export type AreaResult = { ok: true; areaId: string } | { ok: false; message: string; askElsewhere: boolean };

export async function chooseArea(text: string): Promise<AreaResult> {
  const typed = String(text ?? '').slice(0, 200);
  // Checked again on the server, in case the browser check was skipped. Nothing is saved either way.
  if (looksLikeStreetAddress(typed)) return { ok: false, message: ADDRESS_REFUSAL, askElsewhere: false };
  const found = locate(typed);
  if (found.kind === 'area') return { ok: true, areaId: found.area.id };
  if (found.kind === 'other_country') {
    return { ok: false, message: `${found.country} isn't covered yet. So far the bank finder covers the United States only. You can still send a question to a bank there.`, askElsewhere: true };
  }
  const known = (directoryFor('US')?.areas() ?? []).map((a) => `${a.name} (${a.zip})`).join(' and ');
  return { ok: false, message: `I don't have banks for that area. Tonight there are sample banks for ${known} only.`, askElsewhere: false };
}

export type ReportResult = { ok: true } | { ok: false; message: string };

export async function sendReport(bankId: string, form: FormData): Promise<ReportResult> {
  const dir = directoryFor('US');
  const a = await app();
  const known = dir?.areas().some((area) => dir.banksNear(area.id).some((b) => b.bank.id === bankId));
  if (!dir || !known) return { ok: false, message: 'That bank is not in the list.' };
  const text = (name: string) => String(form.get(name) ?? '');
  const checked = validateReport({ school: text('school'), branch: text('branch'), documents: text('documents'), accepted: text('accepted'), howLong: text('howLong'), surprise: text('surprise') });
  if (!checked.ok) return checked;
  await mutate(async (m) => {
    await addReport(m.db, { studentId: a.student.id, country: dir.country, bankId, report: checked.report, now: m.now });
  });
  revalidatePath('/banks');
  return { ok: true };
}
