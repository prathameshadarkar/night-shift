// Screenshots of the Deadlines screen for the morning report. Not part of `npm run verify`.
// Run with: NIGHT_SHIFT_E2E=b1 node scripts/run.mjs playwright test --project=screens tests/browser/deadlines.screens.spec.ts
import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { resetExample, settle } from './helpers';

const OUT = path.join(process.cwd(), 'report', 'screens');

const EMAIL = `From: Housing Office <housing@northfield.example>
Date: Thu, 15 Jul 2027 09:00:00 -0400
Subject: Housing deposit

Hello Asha,

Your housing deposit is due on Friday, July 23 at 5 PM. Orientation begins on August 23.

Housing Office`;

test('the Deadlines screen: the list, a find with questions, and a find ready to save', async ({ page, request }) => {
  fs.mkdirSync(path.join(OUT, '360'), { recursive: true });
  fs.mkdirSync(path.join(OUT, 'laptop'), { recursive: true });
  await resetExample(request);
  await page.goto('/deadlines');
  await expect(page.locator('[data-deadline]')).toHaveCount(2);
  await page.evaluate(() => document.fonts.ready);
  await page.locator('main.screen').screenshot({ path: path.join(OUT, '13-deadlines.png') });

  await page.getByLabel('Paste the email').fill(EMAIL);
  await page.getByRole('button', { name: 'Find the deadlines' }).click();
  await expect(page.locator('[data-found]')).toHaveCount(1);
  await page.locator('main.screen').screenshot({ path: path.join(OUT, '13-deadlines-questions.png') });

  const card = page.locator('[data-found]');
  await card.getByRole('button', { name: '2027', exact: true }).click();
  await card.getByRole('button', { name: 'New York time' }).click();
  await expect(card.locator('[data-both]')).toBeVisible();
  await page.locator('main.screen').screenshot({ path: path.join(OUT, '13-deadlines-ready.png') });

  await page.setViewportSize({ width: 360, height: 780 });

  await settle(page);
  await page.screenshot({ path: path.join(OUT, '360', '13-deadlines.png'), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await settle(page);
  await page.screenshot({ path: path.join(OUT, 'laptop', '13-deadlines.png'), fullPage: true });
});
