// The bottom bar: four places on every screen, and every other page one tap further under "More".
// Nothing here opens the Simulation panel.
import { expect, test } from '@playwright/test';
import { resetExample } from './helpers';

test.beforeEach(async ({ request }) => {
  await resetExample(request);
});

test('the bottom bar has four places and shows where you are', async ({ page }) => {
  await page.goto('/check-in');
  const bar = page.getByRole('navigation', { name: 'Main' });
  await expect(bar.getByRole('link')).toHaveText(['Today', 'Tonight', 'Morning', 'More']);
  await expect(bar.getByRole('link', { name: 'Today' })).toHaveAttribute('aria-current', 'page');

  await bar.getByRole('link', { name: 'Tonight' }).click();
  await expect(page.locator('[data-screen="tonight"]')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Tonight' })).toHaveAttribute('aria-current', 'page');

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Morning' }).click();
  await expect(page.locator('[data-screen="morning"]')).toBeVisible();

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'More' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'More' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'More' })).toHaveAttribute('aria-current', 'page');

  // Each link in the bar is big enough to tap.
  for (const link of await page.getByRole('navigation', { name: 'Main' }).getByRole('link').all()) {
    const box = (await link.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
  }
});

test('every other page opens from More, without the Simulation panel', async ({ page }) => {
  const pages: [RegExp, string][] = [
    [/^Deadlines/, '/deadlines'],
    [/^Banks/, '/banks'],
    [/^Phone plans/, '/phone'],
    [/^Visa reminders/, '/visa'],
    [/^Find roommates/, '/roommates/new'],
    [/^Plan with friends/, '/friends/new'],
    [/^My facts and limits/, '/facts'],
    [/^Demo night/, '/demo'],
    [/^Test results/, '/results'],
    [/^Put it on your phone/, '/install'],
  ];
  for (const [name, address] of pages) {
    await page.goto('/more');
    await page.locator('[data-screen="more"]').getByRole('link', { name }).click();
    await expect(page, address).toHaveURL(new RegExp(`${address.replace(/\//g, '\\/')}(\\?.*)?$`));
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  }
  // And the way back is the same bar, on a page far from the start.
  await page.goto('/facts');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Today' }).click();
  await expect(page.locator('[data-screen="check-in"]')).toBeVisible();
});
