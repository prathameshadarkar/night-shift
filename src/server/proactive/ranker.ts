// Ranking and explaining. This is the only part of looking ahead a model takes part in.
//
// Plain code finds the candidates. The ranker puts them in order and writes the
// one-sentence reason. Tonight a stand-in does it with fixed priority rules. It is
// not an AI, and its order says nothing about how a real model would rank.
import type { CandidateType } from './candidates';

export type RankCandidate = {
  id: string;
  type: CandidateType;
  title: string;
  /** The reason code wrote from the facts. The ranker may reword it, in one sentence. */
  why: string;
  /** Hours until it is too late, when there is a date. */
  hoursLeft: number | null;
  /** True when their office will not open again before it is due. */
  lastChance: boolean;
};

export type RankInput = { now: Date; slot: 'morning' | 'evening'; firstName: string; candidates: RankCandidate[] };

export type RankOutput = {
  /** Candidate ids, most useful first. */
  order: string[];
  /** One sentence for each candidate it wants to reword. Missing ones keep the code-written reason. */
  why: Record<string, string>;
};

export interface Ranker {
  /** Shown with the results, so nobody mistakes the stand-in for the AI. */
  readonly name: string;
  readonly isStandIn: boolean;
  rank(input: RankInput): Promise<RankOutput>;
}

const TYPE_ORDER: CandidateType[] = ['clash', 'dependency', 'deadline', 'overdue_reply', 'page_changed', 'reminder_stale'];

/** Anything due within three days counts as pressing. */
const PRESSING_HOURS = 72;

/**
 * The plain priority rules:
 *   1. tonight is the last chance to ask,
 *   2. then anything due within three days, soonest first,
 *   3. then by kind: clashes, things a job is waiting on, deadlines, late replies, changed pages,
 *   4. then sooner before later.
 */
export function plainOrder(candidates: RankCandidate[]): string[] {
  const band = (c: RankCandidate) => (c.lastChance ? 0 : c.hoursLeft !== null && c.hoursLeft <= PRESSING_HOURS ? 1 : 2);
  const hours = (c: RankCandidate) => c.hoursLeft ?? Number.POSITIVE_INFINITY;
  return [...candidates]
    .sort((a, b) => {
      const byBand = band(a) - band(b);
      if (byBand !== 0) return byBand;
      if (band(a) < 2 && hours(a) !== hours(b)) return hours(a) - hours(b);
      const byType = TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type);
      if (byType !== 0) return byType;
      if (hours(a) !== hours(b)) return hours(a) - hours(b);
      return a.id.localeCompare(b.id);
    })
    .map((c) => c.id);
}

export class StandInRanker implements Ranker {
  readonly name = 'Plain priority rules (a stand-in, not an AI)';
  readonly isStandIn = true;
  async rank(input: RankInput): Promise<RankOutput> {
    return { order: plainOrder(input.candidates), why: {} };
  }
}

/** True for one sentence that ends properly. Used to check reasons before they are shown. */
export function isOneSentence(text: string): boolean {
  const t = text.trim();
  return t.length > 0 && t.length <= 300 && /[.!?]$/.test(t) && !/[.!?]["')\]]?\s+\S/.test(t) && !/[\n\r]/.test(t);
}

/**
 * Makes a ranker's answer safe to use, whatever it returned: unknown ids are dropped, missing ones
 * are added in plain order, and a reason is kept only if it is one sentence.
 */
export function cleanRanking(out: RankOutput, candidates: RankCandidate[]): RankOutput {
  const known = new Set(candidates.map((c) => c.id));
  const order: string[] = [];
  for (const id of Array.isArray(out.order) ? out.order : []) if (known.has(id) && !order.includes(id)) order.push(id);
  for (const id of plainOrder(candidates)) if (!order.includes(id)) order.push(id);
  const why: Record<string, string> = {};
  for (const [id, text] of Object.entries(out.why ?? {})) {
    if (known.has(id) && typeof text === 'string' && isOneSentence(text)) why[id] = text.trim();
  }
  return { order, why };
}
