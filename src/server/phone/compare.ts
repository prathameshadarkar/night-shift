// Compares the three ways to stay connected: roaming, a travel eSIM, a US prepaid plan.
// Plain code, no AI. It adds up what each costs over the stay, points out a price that
// goes up after an intro period, and catches the case the brief describes: the cheapest
// route has no US number, and something else the student is doing needs one.
//
// It compares. It never names a "best" plan and never buys anything.
import type { SamplePlan } from './plans';

export const DEFAULT_MONTHS = 10;
export const MAX_MONTHS = 48;

export type Need = {
  /** True when something else the student is doing needs a US phone number. */
  usNumber: boolean;
  /** Who said so, in one sentence. Null when nothing needs one. */
  why: string | null;
};

export type ComparedPlan = SamplePlan & {
  totalUsd: number;
  /** "$25 a month for 3 months, then $45" */
  priceLine: string;
  /** The costly detail, when there is one: the price after the intro period. */
  costly: string | null;
  warnings: string[];
  cheapest: boolean;
};

export type Compared = {
  months: number;
  plans: ComparedPlan[];
  /** Said once, above the list, when the cheapest route would leave the student without a number she needs. */
  headline: string | null;
};

export function usd(n: number): string {
  return `$${Math.round(n).toLocaleString('en-US')}`;
}

/** A whole number of months from 1 to 48. Anything else becomes the default: one school year. */
export function clampMonths(raw: unknown): number {
  const n = typeof raw === 'string' && /^\d{1,3}$/.test(raw.trim()) ? Number(raw) : typeof raw === 'number' ? raw : NaN;
  if (!Number.isInteger(n) || n < 1 || n > MAX_MONTHS) return DEFAULT_MONTHS;
  return n;
}

/** Everything the plan costs over the stay: the set-up cost, the intro months, then the later price. */
export function totalCost(p: SamplePlan, months: number): number {
  const intro = p.introMonths > 0 ? Math.min(months, p.introMonths) : 0;
  return p.setupUsd + intro * p.introUsd + (months - intro) * p.thenUsd;
}

function priceLine(p: SamplePlan): string {
  const setup = p.setupUsd > 0 ? `, plus ${usd(p.setupUsd)} to start` : '';
  if (p.introMonths > 0 && p.thenUsd !== p.introUsd) return `${usd(p.introUsd)} a month for ${p.introMonths} months, then ${usd(p.thenUsd)}${setup}`;
  return `${usd(p.thenUsd)} a month${setup}`;
}

export function comparePlans(plans: SamplePlan[], months: number, need: Need): Compared {
  const totals = plans.map((p) => totalCost(p, months));
  const lowest = Math.min(...totals);
  const compared: ComparedPlan[] = plans.map((p, i) => {
    const warnings: string[] = [];
    if (need.usNumber && p.usNumber.value === false) warnings.push('No US number, and you need one.');
    if (need.usNumber && p.usNumber.value === null) warnings.push('Not confirmed whether it comes with a US number.');
    const costly = p.introMonths > 0 && p.thenUsd > p.introUsd && months > p.introMonths ? `The price goes from ${usd(p.introUsd)} to ${usd(p.thenUsd)} a month after ${p.introMonths} months.` : null;
    return { ...p, totalUsd: totals[i], priceLine: priceLine(p), costly, warnings, cheapest: totals[i] === lowest };
  });

  let headline: string | null = null;
  const cheapest = compared.find((p) => p.cheapest);
  if (need.usNumber && cheapest && cheapest.usNumber.value !== true) {
    const withNumber = compared.filter((p) => p.usNumber.value === true).sort((a, b) => a.totalUsd - b.totalUsd)[0];
    const next = withNumber ? ` The lowest-cost route with a US number is ${lowerFirst(withNumber.routeName)}: ${usd(withNumber.totalUsd)} over ${months} month${months === 1 ? '' : 's'}.` : ' None of these sample plans is confirmed to come with one.';
    headline = `The lowest-cost route, ${lowerFirst(cheapest.routeName)}, has no US number.${next}`;
  }
  return { months, plans: compared, headline };
}

function lowerFirst(text: string): string {
  return /^[A-Z][a-z ]/.test(text) && !/^US\b/.test(text) ? text[0].toLowerCase() + text.slice(1) : text;
}
