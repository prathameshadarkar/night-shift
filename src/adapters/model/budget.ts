// The spending cap for the real model. Plain code, no AI.
//
// Before every call the cap is checked against the most the call could cost.
// If that could pass the cap, the call is not made and SpendCapReached is thrown.
// After every call the real cost, taken from the usage the API reports, is recorded.
//
// The cap lives in one process. To make it hold across restarts and across
// processes, the caller passes in what was already spent (from the model_usage
// table, or from the ledger file helpers at the bottom of this file).
import fs from 'node:fs';
import path from 'node:path';
import type { Usage } from './types';

/** Where the prices below come from, and when they were read. Check the page again before trusting them. */
export const PRICING_SOURCE = 'https://platform.claude.com/docs/en/about-claude/pricing';
export const PRICING_CHECKED = '2026-12-24';

/** US dollars per million tokens. */
export type Price = {
  input: number;
  output: number;
  /** Writing to the 5-minute prompt cache. */
  cacheWrite: number;
  /** Reading from the prompt cache. */
  cacheRead: number;
  /** Some models charge more when the whole prompt is longer than this many tokens. */
  longPrompt?: { overTokens: number; input: number; output: number; cacheWrite: number; cacheRead: number };
};

/**
 * Prices copied from the "Model pricing" table on the page above.
 * A model that is not in this table is refused: the app never assumes a price.
 */
export const PRICES: Readonly<Record<string, Price>> = {
  'claude-fable-5-2': { input: 8, output: 40, cacheWrite: 10, cacheRead: 0.2 },
  'claude-opus-5-6': { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 },
  'claude-opus-5-5': { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 },
  'claude-sonnet-5-6': { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 },
  'claude-haiku-5-5': {
    input: 0.1,
    output: 0.5,
    cacheWrite: 0.125,
    cacheRead: 0.01,
    longPrompt: { overTokens: 100_000, input: 0.5, output: 2.5, cacheWrite: 0.625, cacheRead: 0.05 },
  },
};

export const DEFAULT_CAP_USD = 5;

export class UnknownModelPrice extends Error {
  override readonly name = 'UnknownModelPrice';
  constructor(readonly model: string) {
    super(`There is no price on record for the model "${model}", so it will not be used. Known models: ${Object.keys(PRICES).join(', ')}.`);
  }
}

export class SpendCapReached extends Error {
  override readonly name = 'SpendCapReached';
  constructor(
    readonly capUsd: number,
    readonly spentUsd: number,
    readonly neededUsd: number,
  ) {
    super(`The spending cap of $${capUsd.toFixed(2)} would be passed. $${spentUsd.toFixed(4)} is already spent or set aside, and this call could cost up to $${neededUsd.toFixed(4)}. No call was made.`);
  }
}

export function priceFor(model: string): Price {
  const price = Object.hasOwn(PRICES, model) ? PRICES[model] : undefined;
  if (!price) throw new UnknownModelPrice(model);
  return price;
}

export type TokenUsage = { inputTokens: number; outputTokens: number; cacheWriteTokens?: number; cacheReadTokens?: number };

function rates(price: Price, promptTokens: number): { input: number; output: number; cacheWrite: number; cacheRead: number } {
  return price.longPrompt && promptTokens > price.longPrompt.overTokens ? price.longPrompt : price;
}

/** What a finished call cost, from the token counts the API reported. */
export function costUsd(model: string, usage: TokenUsage): number {
  const write = usage.cacheWriteTokens ?? 0;
  const read = usage.cacheReadTokens ?? 0;
  const r = rates(priceFor(model), usage.inputTokens + write + read);
  return (usage.inputTokens * r.input + write * r.cacheWrite + read * r.cacheRead + usage.outputTokens * r.output) / 1_000_000;
}

/** The most a call could cost: every input token at the dearest input rate, and the full output allowance used. */
export function worstCaseUsd(model: string, estimatedInputTokens: number, maxOutputTokens: number): number {
  const r = rates(priceFor(model), estimatedInputTokens);
  return (estimatedInputTokens * Math.max(r.input, r.cacheWrite) + maxOutputTokens * r.output) / 1_000_000;
}

/**
 * Reads the cap from NIGHT_SHIFT_SPEND_CAP_USD. Empty means the default of $5.
 * A value that is not a number is an error, never "no limit".
 */
export function capFromEnv(env: Record<string, string | undefined> = process.env): number {
  const raw = (env.NIGHT_SHIFT_SPEND_CAP_USD ?? '').trim();
  if (!raw) return DEFAULT_CAP_USD;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) throw new Error('NIGHT_SHIFT_SPEND_CAP_USD must be a number of US dollars, zero or more, for example 5.');
  return n;
}

/** Money set aside for one call that is in flight. */
export type Hold = { readonly amountUsd: number; done: boolean };

export class SpendCap {
  readonly capUsd: number;
  private spent: number;
  private held = 0;

  constructor(opts: { capUsd?: number; alreadySpentUsd?: number } = {}) {
    const cap = opts.capUsd ?? capFromEnv();
    if (!Number.isFinite(cap) || cap < 0) throw new Error('The spending cap must be zero or more US dollars.');
    const spent = opts.alreadySpentUsd ?? 0;
    if (!Number.isFinite(spent) || spent < 0) throw new Error('The amount already spent must be zero or more US dollars.');
    this.capUsd = cap;
    this.spent = spent;
  }

  /** Real spend so far, including what was passed in as already spent. */
  get spentUsd(): number {
    return this.spent;
  }

  /** Set aside for calls that have not finished yet. */
  get heldUsd(): number {
    return this.held;
  }

  get remainingUsd(): number {
    return Math.max(0, this.capUsd - this.spent - this.held);
  }

  /** Tells the cap about spend recorded elsewhere (for example in the database). It can only raise the total. */
  raiseSpentTo(totalUsd: number): void {
    if (Number.isFinite(totalUsd) && totalUsd > this.spent) this.spent = totalUsd;
  }

  /**
   * Call before every request. If the call could pass the cap it throws SpendCapReached
   * and sets nothing aside. An unknown model throws UnknownModelPrice.
   */
  hold(model: string, estimatedInputTokens: number, maxOutputTokens: number): Hold {
    const needed = worstCaseUsd(model, estimatedInputTokens, maxOutputTokens);
    const committed = this.spent + this.held;
    if (committed + needed > this.capUsd) throw new SpendCapReached(this.capUsd, committed, needed);
    this.held += needed;
    return { amountUsd: needed, done: false };
  }

  /** The call finished. Records what it really cost. */
  settle(hold: Hold, actualCostUsd: number): void {
    if (hold.done) return;
    this.finish(hold);
    this.spent += Number.isFinite(actualCostUsd) ? Math.max(0, actualCostUsd) : hold.amountUsd;
  }

  /** The call failed before it could have been billed. Nothing is recorded. */
  release(hold: Hold): void {
    this.finish(hold);
  }

  /** The call failed and it is not known whether it was billed. The worst case is counted as spent. */
  forfeit(hold: Hold): void {
    const amount = hold.done ? 0 : hold.amountUsd;
    this.finish(hold);
    this.spent += amount;
  }

  private finish(hold: Hold): void {
    if (hold.done) return;
    hold.done = true;
    this.held = Math.max(0, this.held - hold.amountUsd);
  }
}

// ---- An optional ledger file, so one cap can hold across several processes ----

/** Adds usage records to a ledger file, one JSON object per line. */
export function appendToLedger(file: string, records: Usage[]): void {
  if (records.length === 0) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, records.map((r) => JSON.stringify({ ...r, at: new Date().toISOString() })).join('\n') + '\n');
}

/** Total dollars recorded in a ledger file. A missing file is zero. A line that can't be read is ignored. */
export function ledgerTotalUsd(file: string): number {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return 0;
  }
  let total = 0;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      const cost = (JSON.parse(line) as { costUsd?: unknown }).costUsd;
      if (typeof cost === 'number' && Number.isFinite(cost) && cost > 0) total += cost;
    } catch {
      // A broken line is skipped. It can only make the total smaller, so keep the ledger append-only.
    }
  }
  return total;
}
