// Accessibility (WCAG 2.1 A and AA) for the night brief when the student writes the first email herself.
import { expect, test } from '@playwright/test';
import { expectAccessible, expectNoSidewaysScroll, resetExample } from './helpers';

const GOAL = 'Email Professor Lin about the teaching assistant position for Statistics 101. I can talk Thursday at 10 AM or Friday at 2 PM.';

test('the night brief for a teaching job passes, with and without flagged lines', async ({ page, request }) => {
  await resetExample(request);
  await page.goto('/handoff');
  await page.getByLabel('Say it or type it').fill(GOAL);
  await expect(page.getByRole('button', { name: 'Teaching job' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Make a plan' }).click();
  await page.getByRole('link', { name: 'Set my limits' }).click();
  await expect(page.getByText('Which part of this course have you done yourself?')).toBeVisible();
  await expectAccessible(page, 'Night brief (teaching job, nothing written yet)');

  await page.getByLabel('Your first email').fill('To whom it may concern, I am a hard-working and passionate student. I have five years of experience.');
  await expect(page.getByTestId('draft-flags')).toBeVisible();
  await expectAccessible(page, 'Night brief (teaching job, with flagged lines)');
  await expectNoSidewaysScroll(page, 'Night brief (teaching job) at 390px');
  await page.setViewportSize({ width: 360, height: 800 });
  await expectNoSidewaysScroll(page, 'Night brief (teaching job) at 360px');
  await expectAccessible(page, 'Night brief (teaching job) at 360px');
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectNoSidewaysScroll(page, 'Night brief (teaching job) on a laptop');
});
