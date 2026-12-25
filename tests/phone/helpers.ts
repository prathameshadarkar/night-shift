// Shared by the phone-app tests.
import { expect, type Page } from '@playwright/test';

export const GOAL = 'Ask the registrar if I can submit my final transcript on Monday. My college releases it on Saturday.';

export type Watch = { outside: string[]; missing: string[]; errors: string[] };

/**
 * Watches everything the page asks for and everything that goes wrong in it.
 * The phone app must ask only for its own bundled files, and find every one of them.
 */
export function watch(page: Page, baseURL: string): Watch {
  const seen: Watch = { outside: [], missing: [], errors: [] };
  const origin = new URL(baseURL).origin;
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.protocol !== 'data:' && u.protocol !== 'blob:' && u.origin !== origin) seen.outside.push(r.url());
  });
  page.on('response', (r) => {
    if (r.status() >= 400) seen.missing.push(`${r.status()} ${new URL(r.url()).pathname}`);
  });
  page.on('pageerror', (e) => seen.errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') seen.errors.push(m.text());
  });
  return seen;
}

export function expectClean(seen: Watch): void {
  expect(seen.outside, 'requests to anywhere but the app itself').toEqual([]);
  expect(seen.missing, 'files the app asked for and did not find').toEqual([]);
  expect(seen.errors, 'errors in the page').toEqual([]);
}

/** Wipes what the app has saved and rebuilds the example evening, the way a person would: with Start over. */
export async function startOver(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Asha', { timeout: 90_000 });
  await page.getByRole('button', { name: 'Controls' }).tap();
  await page.getByRole('button', { name: 'Start over' }).tap();
  await expect(page.getByTestId('sim-time')).toHaveText('Thu 9:00 PM, Mumbai', { timeout: 90_000 });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Evening, Asha.');
}

/**
 * Moves to another screen the way the app itself does, without loading the app again.
 * (In the Android app nothing ever reloads the page; a test that did so between every
 * screen would be testing something no phone user can do.)
 */
export async function goInApp(page: Page, path: string): Promise<void> {
  await page.evaluate((to) => {
    window.history.pushState(null, '', to);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);
}

export async function noSidewaysScroll(page: Page, name: string): Promise<void> {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `${name} scrolls sideways by ${overflow}px`).toBeLessThanOrEqual(0);
}

/** Hands the night to the agent the way the main flow does, and leaves the reader on Tonight. */
export async function handOffTheRegistrar(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'Look it over' }).first().tap();
  await page.getByLabel('Say it or type it').fill(GOAL);
  await expect(page.getByRole('heading', { name: 'One thing I need first' })).toBeVisible();
  await page.getByRole('button', { name: 'Make a plan' }).tap();
  await expect(page.getByRole('heading', { name: "Here's my plan" })).toBeVisible();
  await page.getByRole('link', { name: 'Set my limits' }).tap();
  const chip = page.getByRole('button', { name: 'Student ID number' });
  await expect(chip).toHaveAttribute('aria-pressed', 'false');
  await chip.tap();
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Approve and go to sleep' }).tap();
  await expect(page.getByRole('heading', { name: "I'm working on three things" })).toBeVisible();
}

export async function skip(page: Page, button: 'Skip 1 hour' | 'Skip to morning' | 'Skip to 9 PM'): Promise<void> {
  const controls = page.getByRole('button', { name: 'Controls' });
  if (await controls.isVisible()) await controls.tap();
  await page.getByRole('button', { name: button }).tap();
}
