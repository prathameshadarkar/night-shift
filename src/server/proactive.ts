// Looking ahead: what is worth raising at the morning report and the evening check-in.
//
// Candidates are found with plain code from things the student gave the app:
// jobs, confirmed deadlines, and things one job is waiting on. It never reads an
// inbox. Nothing found here is ever sent: a suggestion only becomes a job when
// the student hands it off and approves the limits.
import { bothZones, formatMonthDay, isOpen, minutesUntilClose, nextOpen, type OfficeHours } from '@/core/time';
import type { Db } from './db/client';
import type { DeadlineRow } from './deadlines';
import { type StudentRow } from './engine/store';
import { listPlaybooks } from './playbooks';

/** Two weeks for a slow office to answer, plus five days to act on the answer. */
export const LEAD_DAYS = 19;

export const TILES: Record<string, { tile: string; name: string }> = {
  'university-office': { tile: 'tile-university', name: 'University' },
  bank: { tile: 'tile-bank', name: 'Bank' },
  roommates: { tile: 'tile-roommates', name: 'Roommates' },
  phone: { tile: 'tile-phone', name: 'Phone' },
  utilities: { tile: 'tile-utilities', name: 'Utilities' },
  'teaching-job': { tile: 'tile-teaching', name: 'Teaching job' },
  insurance: { tile: 'tile-insurance', name: 'Insurance' },
  arrival: { tile: 'tile-arrival', name: 'Arrival' },
};

export type Suggestion = {
  /** Suggestions of the same kind can be turned off together. */
  kind: string;
  bucket: 'tonight' | 'can_wait';
  title: string;
  /** One sentence: why this appeared. */
  why: string;
  /** The same reason, as the morning report says it. */
  morning: string;
  tile: string;
  /** What has been prepared, said truthfully. */
  ready: string;
  /** Where "Look it over" goes. Null when there is nothing to look over yet. */
  href: string | null;
};

export type Handled = { title: string; note: string; tile: string };

export type LookAhead = { mode: StudentRow['proactive_mode']; tonight: Suggestion[]; canWait: Suggestion[]; handled: Handled[] };

/** The working hours assumed for "their offices" when no particular office is meant. */
export function usualHours(tz: string): OfficeHours {
  return { tz, days: [1, 2, 3, 4, 5], open: '09:00', close: '17:00' };
}

/** True when their office will not open again before the deadline: tonight is the last chance to ask. */
function closedBeforeDue(now: Date, due: Date, hours: OfficeHours): boolean {
  const closeToday = new Date(now.getTime() + minutesUntilClose(now, hours) * 60_000);
  return nextOpen(new Date(closeToday.getTime() + 60_000), hours) >= due;
}

export async function lookAhead(db: Db, student: StudentRow, now: Date): Promise<LookAhead> {
  const out: LookAhead = { mode: student.proactive_mode, tonight: [], canWait: [], handled: [] };

  const recent = await db.query<{ title: string; why: string; detail: { playbookId?: string | null } }>("SELECT title, why, detail FROM suggestions WHERE student_id = $1 AND bucket = 'handled' AND created_at >= $2 ORDER BY created_at", [
    student.id,
    new Date(now.getTime() - 36 * 3_600_000).toISOString(),
  ]);
  out.handled = recent.map((r) => ({ title: r.title, note: r.why, tile: TILES[r.detail?.playbookId ?? '']?.tile ?? 'tile-university' }));

  // "Wait for me": it only works on what it is handed, so it does not look ahead at all.
  if (student.proactive_mode === 'wait') return out;

  const muted = new Set((await db.query<{ kind: string }>('SELECT kind FROM dismissed_kinds WHERE student_id = $1 AND muted', [student.id])).map((m) => m.kind));
  const snoozed = new Set(
    (await db.query<{ kind: string }>("SELECT kind FROM suggestions WHERE student_id = $1 AND status IN ('dismissed', 'snoozed') AND bucket = 'tonight' AND created_at >= $2", [student.id, new Date(now.getTime() - 18 * 3_600_000).toISOString()])).map(
      (s) => s.kind,
    ),
  );
  const built = new Map(listPlaybooks().map((p) => [p.id, p]));
  const hours = usualHours(student.their_tz);

  // 1. One job blocking another: "the bank needs a US number".
  const needs = await db.query<{ needs: string; job_id: string; playbook_id: string; created_at: Date }>(
    'SELECT d.needs, d.job_id, j.playbook_id, d.created_at FROM dependencies d JOIN jobs j ON j.id = d.job_id WHERE d.student_id = $1 ORDER BY d.id',
    [student.id],
  );
  for (const n of needs) {
    const need = built.get(n.playbook_id)?.mayNeed.find((m) => m.needs === n.needs);
    if (!need) continue;
    const kind = `dependency:${need.id}`;
    if (muted.has(kind) || snoozed.has(kind)) continue;
    if (need.playbook) {
      const started = await db.one('SELECT id FROM jobs WHERE student_id = $1 AND playbook_id = $2 AND created_at >= $3', [student.id, need.playbook, new Date(n.created_at).toISOString()]);
      if (started) continue;
    }
    const target = need.playbook ? built.get(need.playbook) : undefined;
    out.tonight.push({
      kind,
      bucket: 'tonight',
      title: need.suggest,
      why: need.whyTonight || need.why,
      morning: need.why,
      tile: TILES[need.playbook ?? '']?.tile ?? 'tile-phone',
      ready: target ? 'Ready to go: I wrote the handoff for you. Nothing sent yet.' : `Not prepared yet: the ${(TILES[need.playbook ?? '']?.name ?? 'next').toLowerCase()} playbook isn't built, so I can't draft this one.`,
      href: target ? `/handoff?playbook=${target.id}&goal=${encodeURIComponent(`${need.suggest}.`)}` : null,
    });
  }

  // 2. Deadlines that need an answer from someone first.
  const deadlines = await db.query<DeadlineRow>('SELECT * FROM deadlines WHERE student_id = $1 AND job_id IS NULL AND due_at > $2 ORDER BY due_at', [student.id, now.toISOString()]);
  for (const d of deadlines) {
    if (!d.needs_answer_from) continue;
    const kind = `deadline:${d.playbook_id ?? 'other'}`;
    if (muted.has(kind)) continue;
    const due = new Date(d.due_at);
    const bringBack = new Date(due.getTime() - LEAD_DAYS * 86_400_000);
    const tile = TILES[d.playbook_id ?? '']?.tile ?? 'tile-university';
    if (now < bringBack) {
      const wait = `Due ${formatMonthDay(due, d.source_tz)}. I will bring it back on ${formatMonthDay(bringBack, d.source_tz)}.`;
      out.canWait.push({ kind, bucket: 'can_wait', title: d.title, why: wait, morning: wait, tile, ready: '', href: null });
      continue;
    }
    if (snoozed.has(kind)) continue;
    const target = d.playbook_id ? built.get(d.playbook_id) : undefined;
    const when = bothZones(due, { tz: d.source_tz, city: student.their_city }, { tz: student.home_tz, city: 'for you' });
    const last = closedBeforeDue(now, due, hours) ? ' Tonight is the last chance to ask before then.' : '';
    out.tonight.push({
      kind,
      bucket: 'tonight',
      title: `Ask the ${d.needs_answer_from} about your ${d.title.toLowerCase()}`,
      why: `It is due ${when}, and it needs an answer from them first.${last}`,
      morning: `It is due ${when}, and it needs an answer from them first.`,
      tile,
      ready: target ? 'Ready to go: I wrote the handoff for you. Nothing sent yet.' : `Not prepared yet: the ${(TILES[d.playbook_id ?? '']?.name ?? 'right').toLowerCase()} playbook isn't built, so I can't draft this one.`,
      href: target ? `/handoff?playbook=${target.id}&deadline=${d.id}&goal=${encodeURIComponent(`Ask the ${d.needs_answer_from} about my ${d.title.toLowerCase()} deadline.`)}` : null,
    });
  }

  // One main suggestion, two at most. The rest waits for tomorrow.
  out.tonight = out.tonight.slice(0, 2);
  return out;
}

/** "Their offices are open for 5 more hours." */
export function officeLine(now: Date, student: StudentRow): string {
  const hours = usualHours(student.their_tz);
  if (isOpen(now, hours)) {
    const left = Math.floor(minutesUntilClose(now, hours) / 60);
    return left >= 1 ? `Their offices are open for ${left} more hour${left === 1 ? '' : 's'}.` : 'Their offices close within the hour.';
  }
  return 'Their offices are closed now. Anything you approve goes out when they open.';
}

/** Records that the student turned a suggestion down. Twice for the same kind stops that kind. */
export async function dismissSuggestion(db: Db, student: StudentRow, s: { kind: string; title: string; why: string }, now: Date, how: 'dismissed' | 'snoozed'): Promise<void> {
  const id = `sug_${now.getTime()}_${Math.abs(hash(s.kind + s.title))}`;
  await db.query("INSERT INTO suggestions (id, student_id, kind, bucket, title, why, status, created_at) VALUES ($1, $2, $3, 'tonight', $4, $5, $6, $7) ON CONFLICT (id) DO NOTHING", [id, student.id, s.kind, s.title, s.why, how, now.toISOString()]);
  if (how === 'dismissed') {
    await db.query(
      `INSERT INTO dismissed_kinds (student_id, kind, times, muted) VALUES ($1, $2, 1, FALSE)
       ON CONFLICT (student_id, kind) DO UPDATE SET times = dismissed_kinds.times + 1, muted = dismissed_kinds.times + 1 >= 2`,
      [student.id, s.kind],
    );
  }
}

function hash(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
  return h;
}
