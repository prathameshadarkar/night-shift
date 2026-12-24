// Shared helpers for the browser tests.
import AxeBuilder from '@axe-core/playwright';
import { expect, type APIRequestContext, type Page } from '@playwright/test';

/** Rebuilds the example evening: Thursday 15 July 2027, 9:00 PM in Mumbai. */
export async function resetExample(request: APIRequestContext): Promise<void> {
  const r = await request.post('/api/test/reset');
  expect(r.ok(), 'the test-only reset control should be on').toBe(true);
}

/** Moves the simulated clock to an exact moment. The agent does whatever falls due on the way. */
export async function advanceTo(request: APIRequestContext, iso: string): Promise<void> {
  const r = await request.post('/api/test/advance', { data: { to: iso } });
  expect(r.ok(), `advance to ${iso}`).toBe(true);
}

/** WCAG 2.1 A and AA checks on the page as it stands. Any violation fails the test. */
export async function expectAccessible(page: Page, name: string): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const problems = results.violations.map((v) => `${v.id}: ${v.help} [${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}]`);
  expect(problems, `accessibility problems on ${name}`).toEqual([]);
}

/** Every screen must fit a 360px-wide phone without sideways scrolling. */
export async function expectNoSidewaysScroll(page: Page, name: string): Promise<void> {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `${name} scrolls sideways by ${overflow}px`).toBeLessThanOrEqual(0);
}

export const MOMENTS = {
  /** Friday 1:32 AM in Mumbai, 4:02 PM Thursday in New York: the Tonight screen in the designs. */
  tonight: '2027-07-15T20:02:00Z',
  /** Friday 7:00 AM in Mumbai: the morning report. */
  morning: '2027-07-16T01:30:00Z',
  /** Friday 9:00 PM in Mumbai: the next evening check-in. */
  nextEvening: '2027-07-16T15:30:00Z',
};

/**
 * After a resize, waits until the page has been laid out and drawn again. Without it a
 * whole-page screenshot can catch the page half way and come out in repeated strips.
 */
export async function settle(page: Page): Promise<void> {
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  await page.waitForTimeout(200);
}
