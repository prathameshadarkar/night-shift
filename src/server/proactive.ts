// Looking ahead: what is worth raising at the morning report and the evening check-in.
//
// How it is put together:
//   - Plain code finds the candidates, every time a screen asks (src/server/proactive/candidates.ts).
//     It uses only what the student gave the app. It never reads an inbox.
//   - Ranking, the one-sentence reason and the groundwork happen at the two check-in times,
//     from the queue, and are stored (src/server/proactive/checkin.ts). The screens show the
//     stored order. Anything found since then is added after it, in plain order.
//   - Nothing here is ever sent. A suggestion only becomes a job the agent may act on when
//     the student looks it over and approves the limits.
import { isOpen, minutesUntilClose } from '@/core/time';
import type { Db } from './db/client';
import { type StudentRow } from './engine/store';
import { findCandidates, LEAD_DAYS, TILES, usualHours, type Candidate, type CandidateType } from './proactive/candidates';
import { preparedJob, stillOpen, toRank, turnedDown, unprepare, type CheckInRecord } from './proactive/checkin';
import { plainOrder } from './proactive/ranker';

export { LEAD_DAYS, TILES, usualHours };

export type Suggestion = {
  /** One suggestion, stable from one check-in to the next. */
  id: string;
  /** Suggestions of the same kind can be turned off together. */
  kind: string;
  kindLabel: string;
  type: CandidateType;
  bucket: 'tonight' | 'can_wait';
  title: string;
  /** One sentence: why this appeared. */
  why: string;
  /** For "can wait": what happens next, e.g. "I will bring it back on August 1." */
  then: string;
  /** The same reason, as the morning report says it. */
  morning: string;
  tile: string;
  /** What has been prepared, said truthfully. */
  ready: string;
  /** Where "Look it over" goes. Null when there is nothing to look over yet. */
  href: string | null;
  /** True when the link leaves the app (an official page to read). */
  external: boolean;
};

export type Handled = { title: string; note: string; tile: string };

export type LookAhead = {
  mode: StudentRow['proactive_mode'];
  tonight: Suggestion[];
  canWait: Suggestion[];
  handled: Handled[];
  /** Kinds of suggestion the student turned down twice. They can be turned back on. */
  stopped: { kind: string; label: string }[];
  /** Who put tonight's suggestions in order at the last check-in. */
  rankedBy: string;
  lastCheckIn: Date | null;
};

function handoffHref(c: Candidate): string | null {
  if (!c.handoff) return null;
  const deadline = c.handoff.deadlineId ? `&deadline=${c.handoff.deadlineId}` : '';
  return `/handoff?playbook=${c.handoff.playbookId}${deadline}&goal=${encodeURIComponent(c.handoff.goal)}`;
}

async function toSuggestion(db: Db, student: StudentRow, c: Candidate, why: string | undefined): Promise<Suggestion> {
  const base = { id: c.id, kind: c.kind, kindLabel: c.kindLabel, type: c.type, bucket: c.bucket, title: c.title, why: why ?? c.why, then: c.then, morning: c.morning, tile: c.tile };
  if (c.bucket === 'can_wait') return { ...base, ready: '', href: null, external: false };
  const drafted = c.handoff?.complete ? await preparedJob(db, student.id, c.id) : null;
  if (drafted) return { ...base, ready: 'Ready to go: the plan and the first email are drafted. Nothing sent yet.', href: `/jobs/${drafted}/plan`, external: false };
  if (c.handoff) return { ...base, ready: 'Ready to go: I wrote the handoff for you. Nothing sent yet.', href: handoffHref(c), external: false };
  if (c.link) return { ...base, ready: `Nothing to prepare: ${c.cannotPrepare}.`, href: c.link.href, external: c.link.external };
  return { ...base, ready: `Not prepared yet: ${c.cannotPrepare}.`, href: null, external: false };
}

export async function lookAhead(db: Db, student: StudentRow, now: Date): Promise<LookAhead> {
  const out: LookAhead = { mode: student.proactive_mode, tonight: [], canWait: [], handled: [], stopped: [], rankedBy: '', lastCheckIn: null };

  const recent = await db.query<{ title: string; why: string; detail: { playbookId?: string | null } }>(
    "SELECT title, why, detail FROM suggestions WHERE student_id = $1 AND bucket = 'handled' AND created_at >= $2 AND created_at <= $3 ORDER BY created_at",
    [student.id, new Date(now.getTime() - 36 * 3_600_000).toISOString(), now.toISOString()],
  );
  out.handled = recent.map((r) => ({ title: r.title, note: r.why, tile: TILES[r.detail?.playbookId ?? '']?.tile ?? 'tile-university' }));
  out.stopped = await db.query<{ kind: string; label: string }>('SELECT kind, label FROM dismissed_kinds WHERE student_id = $1 AND muted ORDER BY kind', [student.id]);
  out.stopped = out.stopped.map((s) => ({ kind: s.kind, label: s.label || s.kind }));

  // "Wait for me": it only works on what it is handed, so it does not look ahead at all.
  if (student.proactive_mode === 'wait') return out;

  const found = stillOpen(await findCandidates(db, student, now), await turnedDown(db, student, now));
  const tonight = found.filter((c) => c.bucket === 'tonight');

  // The order and the reasons come from the last check-in. Anything found since goes after, in plain order.
  const last = await db.one<{ at: Date; result: CheckInRecord }>('SELECT at, result FROM checkins WHERE student_id = $1 AND at <= $2 AND at >= $3 ORDER BY at DESC LIMIT 1', [
    student.id,
    now.toISOString(),
    new Date(now.getTime() - 14 * 3_600_000).toISOString(),
  ]);
  const stored = last?.result.order ?? [];
  const known = tonight.filter((c) => stored.includes(c.id)).sort((a, b) => stored.indexOf(a.id) - stored.indexOf(b.id));
  const fresh = tonight.filter((c) => !stored.includes(c.id));
  const freshOrder = plainOrder(fresh.map(toRank));
  fresh.sort((a, b) => freshOrder.indexOf(a.id) - freshOrder.indexOf(b.id));
  out.rankedBy = last?.result.rankedBy ?? '';
  out.lastCheckIn = last ? new Date(last.at) : null;

  // One main suggestion, two at most. The rest waits for tomorrow.
  for (const c of [...known, ...fresh].slice(0, 2)) out.tonight.push(await toSuggestion(db, student, c, last?.result.why?.[c.id]));
  for (const c of found.filter((x) => x.bucket === 'can_wait')) out.canWait.push(await toSuggestion(db, student, c, undefined));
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

/**
 * Records that the student turned a suggestion down. "snoozed" puts it off until tomorrow.
 * "dismissed" also counts against its kind: twice for the same kind stops that kind.
 * A plan drafted ahead for it is removed, and a changed page counts as read.
 */
export async function dismissSuggestion(
  db: Db,
  student: StudentRow,
  s: { kind: string; title: string; why: string; id?: string; kindLabel?: string; type?: CandidateType },
  now: Date,
  how: 'dismissed' | 'snoozed',
): Promise<void> {
  const id = `sug_${now.getTime()}_${Math.abs(hash(s.kind + s.title + (s.id ?? '')))}`;
  await db.query("INSERT INTO suggestions (id, student_id, kind, bucket, title, why, detail, status, created_at) VALUES ($1, $2, $3, 'tonight', $4, $5, $6::jsonb, $7, $8) ON CONFLICT (id) DO NOTHING", [
    id,
    student.id,
    s.kind,
    s.title,
    s.why,
    JSON.stringify(s.id ? { candidateId: s.id } : {}),
    how,
    now.toISOString(),
  ]);
  if (how === 'dismissed') {
    await db.query(
      `INSERT INTO dismissed_kinds (student_id, kind, label, times, muted) VALUES ($1, $2, $3, 1, FALSE)
       ON CONFLICT (student_id, kind) DO UPDATE SET times = dismissed_kinds.times + 1, muted = dismissed_kinds.times + 1 >= 2, label = EXCLUDED.label`,
      [student.id, s.kind, s.kindLabel ?? s.title],
    );
  }
  if (s.id) await unprepare(db, student.id, s.id);
  if (s.id?.startsWith('page:')) await db.query('UPDATE followed_pages SET seen_at = $3 WHERE id = $1 AND student_id = $2', [s.id.slice(5), student.id, now.toISOString()]);
}

/**
 * Turns a stopped kind of suggestion back on, and forgets how often it was turned down.
 * She asked to see it again, so it is not held back until tomorrow either.
 */
export async function turnBackOn(db: Db, student: StudentRow, kind: string): Promise<void> {
  await db.query('UPDATE dismissed_kinds SET muted = FALSE, times = 0 WHERE student_id = $1 AND kind = $2', [student.id, kind]);
  await db.query("UPDATE suggestions SET status = 'open' WHERE student_id = $1 AND kind = $2 AND bucket = 'tonight' AND status IN ('dismissed', 'snoozed')", [student.id, kind]);
}

function hash(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
  return h;
}
