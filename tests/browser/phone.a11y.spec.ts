// Accessibility checks (WCAG 2.1 A and AA) on the phone screen, at phone, small-phone and laptop widths.
import { test } from '@playwright/test';
import { advanceTo, expectAccessible, expectNoSidewaysScroll, MOMENTS, resetExample } from './helpers';

test('the phone screen passes, before and after a US number is needed', async ({ page, request }) => {
  await resetExample(request);
  await page.goto('/phone');
  await expectAccessible(page, 'Phone (nothing needs a US number)');
  await expectNoSidewaysScroll(page, 'Phone at 390px');

  await advanceTo(request, MOMENTS.morning);
  await page.reload();
  await expectAccessible(page, 'Phone (a US number is needed)');
  await page.setViewportSize({ width: 360, height: 800 });
  await expectNoSidewaysScroll(page, 'Phone at 360px');
  await expectAccessible(page, 'Phone at 360px');
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectNoSidewaysScroll(page, 'Phone on a laptop');
  await expectAccessible(page, 'Phone on a laptop');
});
