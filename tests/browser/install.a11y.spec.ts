// Accessibility checks (WCAG 2.1 A and AA) on the install help page, at phone, small-phone and laptop width.
import { expect, test } from '@playwright/test';
import { expectAccessible, expectNoSidewaysScroll, resetExample } from './helpers';

test('the install help page', async ({ page, request }) => {
  await resetExample(request);
  await page.goto('/install');
  await expect(page.getByRole('heading', { name: 'Put it on your phone' })).toBeVisible();
  for (const [name, width, height] of [['390px', 390, 900], ['360px', 360, 800], ['a laptop', 1280, 900]] as const) {
    await page.setViewportSize({ width, height });
    await expectNoSidewaysScroll(page, `install help at ${name}`);
    await expectAccessible(page, `install help at ${name}`);
  }
  // It can be read and left by keyboard alone.
  await page.setViewportSize({ width: 390, height: 900 });
  await page.getByRole('link', { name: 'Back' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/check-in$/);
});
