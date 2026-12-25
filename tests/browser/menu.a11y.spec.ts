// Accessibility checks (WCAG 2.1 A and AA) on the More page and the bottom bar, at 390px,
// on a 360px phone, on a wide phone and on a laptop.
import { expect, test } from '@playwright/test';
import { expectAccessible, expectNoSidewaysScroll, resetExample } from './helpers';

test.beforeEach(async ({ request }) => {
  await resetExample(request);
});

test('the More page and the bottom bar, at every size', async ({ page }) => {
  await page.goto('/more');
  await expect(page.getByRole('heading', { level: 1, name: 'More' })).toBeVisible();
  await expectAccessible(page, 'more');
  await expectNoSidewaysScroll(page, 'more at 390px');
  for (const [width, height, label] of [
    [360, 800, 'a 360px phone'],
    [430, 932, 'a 430px phone'],
    [1280, 900, 'a laptop'],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expectNoSidewaysScroll(page, `more on ${label}`);
    await expectAccessible(page, `more on ${label}`);
  }
});
