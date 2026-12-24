// Accessibility checks (WCAG 2.1 A and AA) on what the check-in logic adds to the screens:
// a plan drafted ahead, the "What I've stopped suggesting" list, and the results page.
import { expect, test, type Page } from '@playwright/test';
import { advanceTo, expectAccessible, expectNoSidewaysScroll, resetExample } from './helpers';

async function checkAllSizes(page: Page, name: string): Promise<void> {
  await expectAccessible(page, name);
  await expectNoSidewaysScroll(page, `${name} at 390px`);
  await page.setViewportSize({ width: 360, height: 800 });
  await expectNoSidewaysScroll(page, `${name} at 360px`);
  await expectAccessible(page, `${name} at 360px`);
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectNoSidewaysScroll(page, `${name} on a laptop`);
  await expectAccessible(page, `${name} on a laptop`);
  await page.setViewportSize({ width: 390, height: 900 });
}

test('the check-in with a drafted plan, with a stopped kind, and the results page', async ({ page, request }) => {
  await resetExample(request);

  // Saturday 9 PM in Mumbai: the phone plan was drafted ahead.
  await advanceTo(request, '2027-07-17T15:30:00Z');
  await page.goto('/check-in');
  await expect(page.locator('[data-suggestion="dependency:us-phone"]')).toContainText('Ready to go: the plan and the first email are drafted.');
  await checkAllSizes(page, 'Evening check-in (a plan drafted ahead)');

  // Turn the suggestion down on two mornings, so the stopped list shows.
  await advanceTo(request, '2027-07-18T01:30:00Z');
  await page.goto('/morning');
  await page.getByRole('button', { name: 'Not now' }).click();
  await expect(page.getByRole('button', { name: 'Not now' })).toHaveCount(0);
  await advanceTo(request, '2027-07-19T01:30:00Z');
  await page.goto('/morning');
  await page.getByRole('button', { name: 'Not now' }).click();
  await expect(page.getByRole('button', { name: 'Not now' })).toHaveCount(0);
  await page.goto('/check-in');
  await expect(page.getByRole('heading', { name: "What I've stopped suggesting" })).toBeVisible();
  await checkAllSizes(page, 'Evening check-in (a stopped kind)');

  // The stopped list works with the keyboard alone.
  const button = page.getByRole('button', { name: /Turn back on/ });
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: "What I've stopped suggesting" })).toHaveCount(0);

  await page.goto('/results/proactive');
  await checkAllSizes(page, 'Test results: looking ahead');
});
