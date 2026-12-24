// The two daily check-ins: the morning report and the evening check-in.
//
// This is the only place where suggestions are ranked, explained and prepared, and
// it runs twice a day from the queue, not constantly. What it never does, in any
// setting: send a message, share a fact, or agree to anything. A plan it drafts
// ahead stays "planned": the student still has to look it over and approve the limits.
import { ClaudeModel, claudeRanker } from '@/adapters/model/claude';
import type { Model } from '@/adapters/model/types';
import { formatLongDay, formatWeekday, zonedParts, zonedToUtc } from '@/core/time';
import { json, ts, type Db } from '../db/client';
import { createJob, HandoffError } from '../engine/handoff';
import { enqueue } from '../engine/queue';
import { addLog, getStudent, newId, type Ctx, type StudentRow } from '../engine/store';
import { getPlaybook } from '../playbooks';
import { findCandidates, staleReminders, type Candidate } from './candidates';
import { cleanRanking, plainOrder, StandInRanker, type Ranker, type RankCandidate } from './ranker';
import { checkPages, NoLivePages, type PageWatcher } from './watcher';

export type Slot = 'morning' | 'evening';

export type CheckInRecord = {
  slot: Slot;
  mode: StudentRow['proactive_mode'];
  /** Who put the suggestions in order. */
  rankedBy: string;
  rankerIsStandIn: boolean;
  /** Candidate ids worth doing tonight, most useful first. Every one found, not only the two shown. */
  order: string[];
  /** One sentence for each, where the ranker reworded the reason. */
  why: Record<string, string>;
  /** Plans drafted ahead for the student to look over. */
  prepared: { candidateId: string; jobId: string }[];
  /** Reminders the agent moved itself ("Small things" only). */
  moved: string[];
  /** Why nothing was drafted for the top item, when it could not be. */
  notPrepared: string;
  pages: { checked: number; changed: number; failed: number };
};

export type CheckInOptions = { ranker?: Ranker; watcher?: PageWatcher };

const stand = new StandInRanker();

/** The ranker that goes with the model in use: the real model when there is a key, the stand-in otherwise. */
export function rankerFor(model: Model): Ranker {
  return model instanceof ClaudeModel ? claudeRanker(model) : stand;
}

export function toRank(c: Candidate): RankCandidate {
  return { id: c.id, type: c.type, title: c.title, why: c.why, hoursLeft: c.hoursLeft, lastChance: c.lastChance };
}

/** What the student has turned down: kinds stopped for good, and things put off for tonight. */
export async function turnedDown(db: Db, student: StudentRow, now: Date): Promise<{ muted: Set<string>; snoozedKinds: Set<string>; snoozedIds: Set<string> }> {
  const muted = new Set((await db.query<{ kind: string }>('SELECT kind FROM dismissed_kinds WHERE student_id = $1 AND muted', [student.id])).map((m) => m.kind));
  const recent = await db.query<{ kind: string; detail: { candidateId?: string } | null }>(
    "SELECT kind, detail FROM suggestions WHERE student_id = $1 AND status IN ('dismissed', 'snoozed') AND bucket = 'tonight' AND created_at >= $2 AND created_at <= $3",
    [student.id, new Date(now.getTime() - 18 * 3_600_000).toISOString(), now.toISOString()],
  );
  const snoozedKinds = new Set<string>();
  const snoozedIds = new Set<string>();
  for (const r of recent) {
    if (r.detail?.candidateId) snoozedIds.add(r.detail.candidateId);
    else snoozedKinds.add(r.kind);
  }
  return { muted, snoozedKinds, snoozedIds };
}

/** The candidates still worth raising tonight, after what the student turned down is taken out. */
export function stillOpen(candidates: Candidate[], down: { muted: Set<string>; snoozedKinds: Set<string>; snoozedIds: Set<string> }): Candidate[] {
  return candidates.filter((c) => !down.muted.has(c.kind) && !(c.bucket === 'tonight' && (down.snoozedKinds.has(c.kind) || down.snoozedIds.has(c.id))));
}

/** "Small things": the agent moves its own reminders so they stay the day before their deadline. */
export async function syncReminders(db: Db, student: StudentRow, now: Date): Promise<string[]> {
  const moved: string[] = [];
  for (const r of await staleReminders(db, student, now)) {
    const weekday = formatWeekday(r.expected, student.home_tz);
    const note = `Moved to ${weekday} to follow your deadline, which is now ${formatLongDay(r.due, r.sourceTz)}.`;
    await db.query('UPDATE reminders SET remind_at = $2, about = $3, moved_note = $4 WHERE id = $1', [r.id, ts(r.expected), `Due ${formatLongDay(r.due, r.sourceTz)}`, note]);
    await db.query("INSERT INTO suggestions (id, student_id, kind, bucket, title, why, detail, created_at) VALUES ($1, $2, 'reminder_moved', 'handled', $3, $4, $5::jsonb, $6)", [
      newId('sug'),
      student.id,
      r.title,
      note,
      json({ deadlineId: r.deadlineId, playbookId: r.playbookId, by: 'small things' }),
      ts(now),
    ]);
    moved.push(r.id);
  }
  return moved;
}

/** The plan drafted ahead for a suggestion, if there is one and it is still waiting to be looked over. */
export async function preparedJob(db: Db, studentId: string, candidateId: string): Promise<string | null> {
  const row = await db.one<{ job_id: string; status: string }>(
    'SELECT p.job_id, j.status FROM prepared_suggestions p JOIN jobs j ON j.id = p.job_id WHERE p.student_id = $1 AND p.candidate_id = $2',
    [studentId, candidateId],
  );
  return row && row.status === 'planned' ? row.job_id : null;
}

/**
 * Drafts the plan and the first email for a suggestion, through the same createJob the handoff
 * screen uses. The job stays "planned". Nothing is approved and nothing is sent.
 * It is never made twice: an earlier draft that is still waiting is used again.
 */
export async function prepare(ctx: Ctx, student: StudentRow, c: Candidate): Promise<{ jobId: string | null; why: string }> {
  if (!c.handoff) return { jobId: null, why: c.cannotPrepare || 'there is nothing to draft for this one' };
  if (!c.handoff.complete) return { jobId: null, why: 'you have to say what to ask, so I wrote the handoff and left the plan for you' };
  const existing = await preparedJob(ctx.db, student.id, c.id);
  if (existing) return { jobId: existing, why: '' };
  // A draft that was approved, stopped or removed is finished with. Forget the link and start fresh.
  await ctx.db.query('DELETE FROM prepared_suggestions WHERE student_id = $1 AND candidate_id = $2', [student.id, c.id]);
  if (getPlaybook(c.handoff.playbookId).channel !== 'email') return { jobId: null, why: 'this kind of job starts from its own screen' };
  try {
    const jobId = await createJob(ctx, { studentId: student.id, playbookId: c.handoff.playbookId, goal: c.handoff.goal, deadlineId: c.handoff.deadlineId ?? undefined });
    const now = ctx.clock.now();
    await ctx.db.query('INSERT INTO prepared_suggestions (student_id, candidate_id, job_id, created_at) VALUES ($1, $2, $3, $4)', [student.id, c.id, jobId, ts(now)]);
    await addLog(ctx.db, { jobId, at: now, step: 'plan', title: 'Drafted this ahead of your check-in', note: 'Nothing is sent until you look it over and approve the limits.', data: { preparedFor: c.id } });
    return { jobId, why: '' };
  } catch (err) {
    if (err instanceof HandoffError) return { jobId: null, why: err.message };
    throw err;
  }
}

/** Removes a plan drafted ahead, when the student turns the suggestion down. Only an unapproved draft is ever removed. */
export async function unprepare(db: Db, studentId: string, candidateId: string): Promise<void> {
  const row = await db.one<{ job_id: string; status: string }>(
    'SELECT p.job_id, j.status FROM prepared_suggestions p JOIN jobs j ON j.id = p.job_id WHERE p.student_id = $1 AND p.candidate_id = $2',
    [studentId, candidateId],
  );
  if (!row) return;
  await db.query('DELETE FROM prepared_suggestions WHERE student_id = $1 AND candidate_id = $2', [studentId, candidateId]);
  if (row.status !== 'planned') return;
  await db.query('UPDATE deadlines SET job_id = NULL WHERE job_id = $1 AND student_id = $2', [row.job_id, studentId]);
  await db.query("DELETE FROM jobs WHERE id = $1 AND student_id = $2 AND status = 'planned'", [row.job_id, studentId]);
}

/** Removes every plan drafted ahead that the student has not approved. Used when they switch to "Wait for me". */
export async function unprepareAll(db: Db, studentId: string): Promise<void> {
  const rows = await db.query<{ candidate_id: string }>('SELECT candidate_id FROM prepared_suggestions WHERE student_id = $1', [studentId]);
  for (const r of rows) await unprepare(db, studentId, r.candidate_id);
}

/**
 * Runs one check-in for one student. Safe to run twice for the same moment: the second run
 * returns what the first one stored.
 */
export async function runCheckIn(ctx: Ctx, studentId: string, slot: Slot, opts: CheckInOptions = {}): Promise<CheckInRecord> {
  const { db } = ctx;
  const now = ctx.clock.now();
  const student = await getStudent(db, studentId);
  const before = await db.one<{ result: CheckInRecord }>('SELECT result FROM checkins WHERE student_id = $1 AND at = $2', [studentId, ts(now)]);
  if (before) return before.result;

  const record: CheckInRecord = { slot, mode: student.proactive_mode, rankedBy: 'Nobody: you asked me to wait for you', rankerIsStandIn: true, order: [], why: {}, prepared: [], moved: [], notPrepared: '', pages: { checked: 0, changed: 0, failed: 0 } };

  // "Wait for me": it looks at nothing and prepares nothing.
  if (student.proactive_mode !== 'wait') {
    const pages = await checkPages(db, opts.watcher ?? new NoLivePages(), student, now);
    record.pages = { checked: pages.checked, changed: pages.changed.length, failed: pages.failed.length };

    // "Small things": also keep its own reminders in step with their deadlines.
    if (student.proactive_mode === 'small') record.moved = await syncReminders(db, student, now);

    const found = stillOpen(await findCandidates(db, student, now), await turnedDown(db, student, now));
    const tonight = found.filter((c) => c.bucket === 'tonight');
    const ranker = opts.ranker ?? rankerFor(ctx.model);
    record.rankedBy = ranker.name;
    record.rankerIsStandIn = ranker.isStandIn;
    if (tonight.length === 0) {
      // Nothing worth raising: no model call, nothing prepared, and it stays quiet.
      record.order = [];
    } else {
      const input = tonight.map(toRank);
      try {
        const ranked = cleanRanking(await ranker.rank({ now, slot, firstName: student.first_name, candidates: input }), input);
        record.order = ranked.order;
        record.why = ranked.why;
      } catch {
        // A failed or refused ranking call never blocks the check-in: fall back to the plain rules.
        record.order = plainOrder(input);
        record.rankedBy = `${ranker.name} could not answer, so the plain priority rules were used`;
        record.rankerIsStandIn = true;
      }
      // For the top item, do the groundwork first.
      const top = tonight.find((c) => c.id === record.order[0]);
      if (top) {
        const made = await prepare(ctx, student, top);
        if (made.jobId) record.prepared.push({ candidateId: top.id, jobId: made.jobId });
        else record.notPrepared = made.why;
      }
    }
  }

  await db.query('INSERT INTO checkins (student_id, at, slot, mode, ranked_by, result) VALUES ($1, $2, $3, $4, $5, $6::jsonb) ON CONFLICT (student_id, at) DO NOTHING', [studentId, ts(now), slot, student.proactive_mode, record.rankedBy, json(record)]);
  return record;
}

/** The queue job. */
export async function handleCheckIn(ctx: Ctx, p: { studentId: string; slot: Slot }): Promise<void> {
  await runCheckIn(ctx, p.studentId, p.slot === 'morning' ? 'morning' : 'evening');
}

/**
 * Puts the two daily check-ins of every student on the queue for the stretch of time that is
 * about to pass. Each has its own key, so it can only ever be added once.
 */
export async function scheduleCheckIns(db: Db, from: Date, until: Date): Promise<void> {
  if (until <= from) return;
  const students = await db.query<Pick<StudentRow, 'id' | 'home_tz' | 'wake_time' | 'checkin_time'>>('SELECT id, home_tz, wake_time, checkin_time FROM students');
  const days = Math.min(60, Math.ceil((until.getTime() - from.getTime()) / 86_400_000) + 2);
  // Students who share a time zone and the same two times share the same moments, so those are worked out once.
  const groups = new Map<string, { tz: string; wake: string; evening: string; ids: string[] }>();
  for (const s of students) {
    const key = `${s.home_tz}|${s.wake_time}|${s.checkin_time}`;
    const g = groups.get(key) ?? { tz: s.home_tz, wake: s.wake_time, evening: s.checkin_time, ids: [] };
    g.ids.push(s.id);
    groups.set(key, g);
  }
  for (const g of groups.values()) {
    const start = zonedParts(from, g.tz);
    for (let i = -1; i < days; i++) {
      const d = new Date(Date.UTC(start.year, start.month - 1, start.day + i));
      for (const [slot, hhmm] of [
        ['morning', g.wake],
        ['evening', g.evening],
      ] as const) {
        const [hour, minute] = hhmm.split(':').map(Number);
        const at = zonedToUtc({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour, minute }, g.tz).date;
        if (at <= from || at > until) continue;
        for (const id of g.ids) await enqueue(db, { kind: 'checkin', runAt: at, payload: { studentId: id, slot }, key: `checkin:${id}:${at.toISOString()}`, now: from });
      }
    }
  }
}
