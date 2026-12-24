// Screenshots of Demo night for report/screens. Not part of `npm run verify`.
// The first one is the designed view: 1280px wide at 2x, at 1:35 AM in Mumbai, university office.
import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { settle } from './helpers';

const OUT = path.join(process.cwd(), 'report', 'screens');

test.use({ viewport: { width: 1280, height: 1070 }, deviceScaleFactor: 2, reducedMotion: 'no-preference' });

test('Demo night: the designed view, the end of each night, and a 360px phone', async ({ page }) => {
  fs.mkdirSync(path.join(OUT, '360'), { recursive: true });
  await page.goto('/demo');
  await expect(page.getByTestId('mumbai-clock')).toHaveText('1:35 AM');
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(OUT, '12-demo-night.png'), fullPage: true });

  const slider = page.getByLabel('Drag through the night');
  await slider.focus();
  await page.keyboard.press('End');
  await page.getByRole('heading', { level: 1 }).click();
  await expect(page.locator('[data-event="done"]')).toBeVisible();
  await page.screenshot({ path: path.join(OUT, '12-demo-night-end.png'), fullPage: true });

  await page.getByRole('button', { name: /Bank account/ }).click();
  await expect(page.locator('[data-event="done"]')).toContainText('Bank visit booked.');
  await page.screenshot({ path: path.join(OUT, '12-demo-night-bank.png'), fullPage: true });

  await page.getByRole('button', { name: /Find roommates/ }).click();
  await expect(page.locator('[data-event="done"]')).toContainText('Two people fit.');
  await page.screenshot({ path: path.join(OUT, '12-demo-night-roommates.png'), fullPage: true });

  await page.setViewportSize({ width: 360, height: 780 });

  await settle(page);
  await page.screenshot({ path: path.join(OUT, '360', '12-demo-night.png'), fullPage: true });
});
