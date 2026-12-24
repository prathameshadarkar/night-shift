// Takes the bank finder screenshots for the morning report. Not part of `npm run verify`.
// Run: NIGHT_SHIFT_E2E=bank node scripts/run.mjs playwright test --project=screens tests/browser/bank.screens.spec.ts
import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { advanceTo, MOMENTS, resetExample, settle } from './helpers';

const dir = path.join(process.cwd(), 'report', 'screens');
const screen = 'main[data-screen="banks"]';

test.beforeEach(async ({ request }) => {
  fs.mkdirSync(dir, { recursive: true });
  await resetExample(request);
});

test('bank finder: after the branch answered (the designed state), before it, and with more facts open', async ({ page, request }) => {
  await page.goto('/banks');
  await expect(page.getByText('Not confirmed').first()).toBeVisible();
  await page.locator(screen).screenshot({ path: path.join(dir, '11-bank-finder-before-the-branch-answers.png') });

  await advanceTo(request, MOMENTS.morning);
  await page.goto('/banks');
  await expect(page.getByText(/Confirmed by the branch on July 16/)).toBeVisible();
  await page.locator(screen).screenshot({ path: path.join(dir, '11-bank-finder.png') });

  await page.getByRole('button', { name: 'More facts about Harbor Street Bank' }).click();
  await page.locator(screen).screenshot({ path: path.join(dir, '11-bank-finder-more-facts.png') });
});

test('bank finder: at 360px and on a laptop', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await settle(page);
  await page.goto('/banks');
  await page.screenshot({ path: path.join(dir, '11-bank-finder-360px.png'), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await settle(page);
  await page.goto('/banks');
  await page.screenshot({ path: path.join(dir, '11-bank-finder-laptop.png'), fullPage: true });
});
