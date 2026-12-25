// The simulation controls on a phone: a sheet over the foot of the screen that closes after
// each action, with the "Simulation" line always in view. And screens that fill a wider phone.
import { expect, test } from '@playwright/test';
import { resetExample } from './helpers';

test.use({ viewport: { width: 412, height: 915 } });

test.beforeEach(async ({ request }) => {
  await resetExample(request);
});

test('the controls open as a sheet, leave the page where it was, and close after each action', async ({ page }) => {
  await page.goto('/check-in');
  const heading = page.getByRole('heading', { level: 1 });
  const before = (await heading.boundingBox())!;
  const panel = page.locator('#simbar-panel');
  await expect(panel).toBeHidden();

  await page.getByRole('button', { name: 'Controls' }).click();
  await expect(panel).toBeVisible();
  // The page underneath did not move, and the sheet sits at the foot of the screen.
  expect((await heading.boundingBox())!.y).toBe(before.y);
  const box = (await panel.boundingBox())!;
  expect(Math.round(box.y + box.height)).toBe(915);
  // It still says, at the top, that this is a simulation.
  await expect(page.getByText('Simulation.', { exact: true })).toBeVisible();
  await expect(page.getByTestId('sim-time')).toBeVisible();
  await expect(page.getByText('The people and messages are invented. No email is sent.', { exact: false })).toBeVisible();

  // An action closes it.
  await page.getByRole('button', { name: 'Skip 1 hour' }).click();
  await expect(panel).toBeHidden();
  await expect(page.getByRole('button', { name: 'Controls' })).toBeVisible();

  // So does Escape, a tap outside, Hide, and following a link.
  await page.getByRole('button', { name: 'Controls' }).click();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await page.getByRole('button', { name: 'Controls' }).click();
  await page.mouse.click(200, 300);
  await expect(panel).toBeHidden();
  await page.getByRole('button', { name: 'Controls' }).click();
  await page.getByRole('button', { name: 'Hide' }).click();
  await expect(panel).toBeHidden();
  await page.getByRole('button', { name: 'Controls' }).click();
  await page.getByRole('navigation', { name: 'All screens' }).getByRole('link', { name: 'Deadlines' }).click();
  await expect(page).toHaveURL(/\/deadlines$/);
  await expect(page.locator('#simbar-panel')).toBeHidden();
});

test('a screen fills the width of a wider phone, with no strips at the sides', async ({ page }) => {
  for (const width of [412, 430, 480]) {
    await page.setViewportSize({ width, height: 915 });
    await page.goto('/check-in');
    const screen = (await page.locator('[data-screen="check-in"]').boundingBox())!;
    expect(screen.x, `left edge at ${width}px`).toBe(0);
    expect(screen.width, `width at ${width}px`).toBe(width);
    const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(sideways, `sideways scroll at ${width}px`).toBe(0);
  }
});
