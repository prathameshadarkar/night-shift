// Everything the bank finder screen shows, put together from the directory, the
// student's own conversations with branches, and student reports.
//
// "Confirmed by the branch" is never stored. It is worked out each time from the
// messages a branch actually sent, so it can't drift from what was really said.
import { formatMonthDay } from '@/core/time';
import type { Db } from '../db/client';
import { getFacts, type StudentRow } from '../engine/store';
import { directoryFor, FACT_LABELS, FACT_ORDER, type Area, type DirectoryBank, type DirectoryFact } from './directory';
import { listReports } from './reports';
import { askHref, dayLabel, isoDayIn, isStale, readSsnAnswer, ssnValue, summariseReports, type BankFactKey, type ReportSummary, type SsnAnswer } from './rules';

export const NOT_CONFIRMED = 'Not confirmed';
export const SAMPLE_FOOTER = 'Sample banks. We compare facts and never rank a "best" bank. Banks can\'t pay to appear.';

export type FactView = {
  key: BankFactKey;
  label: string;
  /** The value, or "Not confirmed" when no official source backs it. */
  value: string;
  status: 'website' | 'branch' | 'not_confirmed';
  /** Checked more than 60 days ago. */
  stale: boolean;
  /** "July 2" or "July 16": the day it was checked or confirmed. Null when not confirmed. */
  day: string | null;
  /** One plain sentence about where it came from and when. */
  sourceText: string;
  /** The exact sentence that supports it. */
  quote: string | null;
  /** The source link. For a branch's own answer this is the conversation in the app. */
  sourceUrl: string | null;
  /** True when the link is part of the invented sample and leads nowhere real. */
  sampleLink: boolean;
  /** Where "Ask them tonight" goes. Null when there is nothing to ask. */
  askHref: string | null;
};

export type BankCardView = {
  id: string;
  name: string;
  art: string;
  branchName: string;
  distance: number;
  feeAmount: number | null;
  ssnRank: number;
  fee: FactView;
  ssn: FactView;
  /** All the facts, in a fixed order, for "More facts". */
  facts: FactView[];
  /** The line under the two facts on the card. */
  sourceLine: string;
  /** The big button: the first of the two facts on the card that nobody has confirmed. */
  ask: { href: string; about: string } | null;
  reports: ReportSummary;
  /** "No data" when the bank is not in the public complaint data. Never "no complaints". */
  complaints: string;
  reviewsUrl: string | null;
  sample: boolean;
};

export type BanksView = {
  country: string;
  sample: boolean;
  area: Area;
  areas: Area[];
  banks: BankCardView[];
  /** The student's school, to save typing in a report. */
  school: string;
  footer: string;
};

export type BranchAnswer = SsnAnswer & { at: Date; jobId: string };

/**
 * The latest readable answer about the Social Security number that this branch itself sent
 * the student, in a bank job. Messages from any other address are never used.
 */
export async function branchSsnAnswer(db: Db, studentId: string, branchEmail: string): Promise<BranchAnswer | null> {
  const rows = await db.query<{ body: string; at: Date; job_id: string }>(
    `SELECT m.body, m.at, j.id AS job_id
       FROM messages m
       JOIN conversations c ON c.id = m.conversation_id
       JOIN jobs j ON j.id = c.job_id
      WHERE j.student_id = $1 AND j.playbook_id = 'bank'
        AND m.direction = 'in' AND m.status = 'received'
        AND lower(m.from_address) = lower($2) AND lower(c.counterpart_address) = lower($2)
      ORDER BY m.at DESC, m.id DESC`,
    [studentId, branchEmail],
  );
  for (const r of rows) {
    const answer = readSsnAnswer(r.body);
    if (answer) return { ...answer, at: new Date(r.at), jobId: r.job_id };
  }
  return null;
}

/** One fact from the directory, as the screen shows it. Exported so the rules can be tested on their own. */
export function websiteFact(bank: Pick<DirectoryBank, 'name'>, f: DirectoryFact, now: Date, tz: string): FactView {
  const label = FACT_LABELS[f.key];
  const src = f.source;
  // No official source, or fewer than two checks that agree: not confirmed.
  if (!src || src.checks < 2 || !f.value) {
    return { key: f.key, label, value: NOT_CONFIRMED, status: 'not_confirmed', stale: false, day: null, sourceText: src && f.value ? 'Only one check so far, so not confirmed yet.' : 'No official source yet.', quote: null, sourceUrl: null, sampleLink: false, askHref: askHref(bank.name, f.key) };
  }
  const stale = isStale(src.checkedOn, now, tz);
  return {
    key: f.key,
    label,
    value: f.value,
    status: 'website',
    stale,
    day: dayLabel(src.checkedOn),
    sourceText: `From ${src.label}, checked ${dayLabel(src.checkedOn, true)}.${stale ? ' May have changed.' : ''}`,
    quote: src.quote,
    sourceUrl: src.url,
    sampleLink: true,
    askHref: null,
  };
}

function branchFact(answer: BranchAnswer, now: Date, tz: string): FactView {
  const day = formatMonthDay(answer.at, tz);
  const stale = isStale(isoDayIn(answer.at, tz), now, tz);
  return {
    key: 'ssn',
    label: FACT_LABELS.ssn,
    value: ssnValue(answer),
    status: 'branch',
    stale,
    day,
    sourceText: `Confirmed by the branch on ${day}.${stale ? ' May have changed.' : ''}`,
    quote: answer.sentence,
    sourceUrl: `/jobs/${answer.jobId}/conversation`,
    sampleLink: false,
    askHref: null,
  };
}

/** The line under the two facts on the card, like the design: where they came from, then the reports. */
export function sourceLine(fee: FactView, ssn: FactView, reportsLine: string): string {
  const parts: string[] = [];
  if (ssn.status === 'branch') {
    parts.push(`Confirmed by the branch on ${ssn.day}.`);
    if (fee.status === 'website') parts.push(`Fee from their website, ${fee.day}.`);
  } else if (fee.status === 'website' && ssn.status === 'website') {
    if (fee.day === ssn.day) parts.push(`From their website, ${fee.day}.`);
    else parts.push(`Fee from their website, ${fee.day}.`, `SSN rule from their website, ${ssn.day}.`);
  } else if (fee.status === 'website') parts.push(`Fee from their website, ${fee.day}.`);
  else if (ssn.status === 'website') parts.push(`SSN rule from their website, ${ssn.day}.`);
  else parts.push('No official source yet.');
  if (fee.stale || ssn.stale) parts.push('May have changed.');
  parts.push(reportsLine);
  return parts.join(' ');
}

export async function banksView(db: Db, student: StudentRow, now: Date, opts: { areaId?: string | null } = {}): Promise<BanksView> {
  const dir = directoryFor('US')!;
  const tz = student.home_tz;
  const facts = await getFacts(db, student.id);
  const wanted = facts.find((f) => f.key === 'areas')?.value ?? '';
  const areas = dir.areas();
  // The area in the address bar, else the first area the student has told the app about, else the first sample area.
  const area = areas.find((a) => a.id === opts.areaId) ?? areas.find((a) => wanted.toLowerCase().includes(a.name.toLowerCase())) ?? areas[0];

  const banks: BankCardView[] = [];
  for (const { bank, distanceMiles } of dir.banksNear(area.id)) {
    const answer = await branchSsnAnswer(db, student.id, bank.branchEmail);
    const views = FACT_ORDER.map((key) => {
      const f = bank.facts.find((x) => x.key === key) ?? { key, value: '', source: null };
      return key === 'ssn' && answer ? branchFact(answer, now, tz) : websiteFact(bank, f, now, tz);
    });
    const fee = views.find((v) => v.key === 'monthly_fee')!;
    const ssn = views.find((v) => v.key === 'ssn')!;
    const websiteRank = bank.facts.find((f) => f.key === 'ssn')?.ssnRank ?? 0;
    const ssnRank = ssn.status === 'branch' ? (answer!.answer === 'yes' ? 0 : 3) : ssn.status === 'website' ? websiteRank : 2;
    const reports = summariseReports(await listReports(db, dir.country, bank.id, tz));
    const firstGap = [ssn, fee].find((v) => v.status === 'not_confirmed');
    banks.push({
      id: bank.id,
      name: bank.name,
      art: bank.art,
      branchName: bank.branchName,
      distance: distanceMiles,
      feeAmount: fee.status === 'not_confirmed' ? null : bank.feeAmount,
      ssnRank,
      fee,
      ssn,
      facts: views,
      sourceLine: sourceLine(fee, ssn, reports.line),
      ask: firstGap?.askHref ? { href: firstGap.askHref, about: firstGap.label } : null,
      reports,
      complaints: bank.complaintsPerBillion === null ? 'No data' : `${bank.complaintsPerBillion} for every billion dollars of deposits`,
      reviewsUrl: bank.reviewsUrl,
      sample: dir.sample,
    });
  }
  return { country: dir.country, sample: dir.sample, area, areas, banks, school: facts.find((f) => f.key === 'school')?.value ?? '', footer: SAMPLE_FOOTER };
}
