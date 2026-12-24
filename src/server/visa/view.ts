// What the visa reminders screen shows, and the few things it can change.
import { ts, type Db } from '../db/client';
import type { StudentRow } from '../engine/store';
import { consulateById, NOT_ADVICE, SAMPLE_CONSULATES, SAMPLE_VISA_TYPES, VISA_STEPS, type VisaStep } from './data';
import { listDates, type DateView } from './dates';
import { checkPages, FOLLOWED_PAGES, pageNoticeText, SamplePageWatcher } from './pages';
import { checkForUpdate, EXAMPLE_UPDATES, getWatch, listAlerts, listNotices, prettyDate, SampleWaitTimes, type CheckResult } from './waittimes';

export type VisaView = {
  notAdvice: string[];
  consulates: { id: string; label: string }[];
  visaTypes: { id: string; label: string }[];
  watch: { consulateId: string; visaType: string; city: string; country: string } | null;
  /** Set when alerts were stopped because an update did not look as expected. */
  stopped: string | null;
  examples: { played: number; total: number };
  alerts: { id: string; message: string; about: string }[];
  steps: (VisaStep & { done: boolean })[];
  stepsDone: number;
  dates: DateView[];
  pageNotices: { id: string; text: string; title: string; url: string }[];
  zones: { home: string; their: string };
};

export async function visaView(db: Db, student: StudentRow, now: Date): Promise<VisaView> {
  const watch = await getWatch(db, student.id);
  const consulate = watch ? consulateById(watch.consulate_id) : null;
  const done = new Set((await db.query<{ step_id: string }>('SELECT step_id FROM visa_steps WHERE student_id = $1 AND done_at IS NOT NULL', [student.id])).map((r) => r.step_id));
  const alerts = await listAlerts(db, student.id);
  const notices = (await listNotices(db, student.id)).filter((n) => n.kind === 'page_changed');
  return {
    notAdvice: NOT_ADVICE,
    consulates: SAMPLE_CONSULATES.map((c) => ({ id: c.id, label: `${c.city}, ${c.country}` })),
    visaTypes: SAMPLE_VISA_TYPES.map((v) => ({ id: v.id, label: v.label })),
    watch: watch && consulate ? { consulateId: watch.consulate_id, visaType: watch.visa_type, city: consulate.city, country: consulate.country } : null,
    stopped: watch?.alerts_stopped ? (watch.stopped_reason ?? 'An update did not look the way I expected.') : null,
    examples: { played: watch?.examples_played ?? 0, total: EXAMPLE_UPDATES },
    alerts: alerts.map((a) => ({ id: a.id, message: a.message, about: `Official monthly estimate, not a live slot. Update dated ${prettyDate(a.published_on)}. Source: ${a.source}.` })),
    steps: VISA_STEPS.map((s) => ({ ...s, done: done.has(s.id) })),
    stepsDone: VISA_STEPS.filter((s) => done.has(s.id)).length,
    dates: await listDates(db, student, now),
    pageNotices: notices.flatMap((n) => {
      const page = FOLLOWED_PAGES.find((p) => p.id === n.detail);
      return page ? [{ id: n.id, text: pageNoticeText(true), title: page.title, url: page.url }] : [];
    }),
    zones: { home: student.home_city, their: student.their_city },
  };
}

/** Ticks or unticks one step of the checklist. */
export async function setStep(db: Db, studentId: string, stepId: string, done: boolean, now: Date): Promise<boolean> {
  if (!VISA_STEPS.some((s) => s.id === stepId)) return false;
  await db.query(
    `INSERT INTO visa_steps (student_id, step_id, done_at) VALUES ($1, $2, $3)
     ON CONFLICT (student_id, step_id) DO UPDATE SET done_at = EXCLUDED.done_at`,
    [studentId, stepId, done ? ts(now) : null],
  );
  return true;
}

/**
 * Plays the next of the six example monthly updates through the real comparing code.
 * This is how the simulation shows an alert without reading any real page.
 */
export async function playNextExample(db: Db, studentId: string, now: Date): Promise<CheckResult & { played: number }> {
  const watch = await getWatch(db, studentId);
  if (!watch) return { status: 'no_watch', alerts: [], detail: 'Pick a consulate first.', played: 0 };
  if (watch.examples_played >= EXAMPLE_UPDATES) return { status: 'already_seen', alerts: [], detail: 'All six example updates have been played.', played: watch.examples_played };
  const index = watch.examples_played;
  const result = await checkForUpdate(db, studentId, new SampleWaitTimes(index), now);
  await checkPages(db, studentId, new SamplePageWatcher(index), now);
  await db.query('UPDATE visa_watch SET examples_played = examples_played + 1 WHERE student_id = $1', [studentId]);
  return { ...result, played: index + 1 };
}
