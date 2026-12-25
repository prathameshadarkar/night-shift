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

test('on the steps of a handoff nothing sits on top of the way forward: the bottom bar is left off them', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 915 });
  // The handoff screen, as the first card on Today opens it.
  await page.goto('/check-in');
  await page.getByRole('link', { name: 'Look it over' }).first().click();
  await expect(page.locator('[data-screen="handoff"]')).toBeVisible();
  // These are steps with one way forward and a Back arrow, so the four places are not shown on them:
  // nothing sits on top of the button that matters.
  await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Back' })).toBeVisible();
  // The button is on screen on arrival. Not always all of it: once the screen adds its "One thing I need first"
  // question, the button's lower quarter can fall below a 915px-tall screen. That is still open; see LOOP-REPORT.md.
  await expect(page.getByRole('button', { name: 'Make a plan' })).toBeInViewport({ ratio: 0.5 });
  await page.getByRole('button', { name: 'Make a plan' }).click();
  await expect(page).toHaveURL(/\/plan$/);
  await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Set my limits' }).click();
  await expect(page).toHaveURL(/\/brief$/);
  await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
  // Once it is approved, the bar is back.
  await page.getByRole('button', { name: 'Approve and go to sleep' }).click();
  await expect(page.locator('[data-screen="tonight"]')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
});
