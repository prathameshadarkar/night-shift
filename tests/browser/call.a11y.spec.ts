// Accessibility checks (WCAG 2.1 A and AA) on the call plan, at phone, small-phone and laptop widths,
// and the save box worked by keyboard alone.
import { expect, test } from '@playwright/test';
import { expectAccessible, expectNoSidewaysScroll, resetExample } from './helpers';

const GOAL = "Find out what's included in our rent and what we have to set up before August 15.";

test('the call plan passes, empty, with an error and with a saved answer', async ({ page, request }) => {
  await resetExample(request);
  await page.goto('/handoff?playbook=utilities');
  await page.getByLabel('Say it or type it').fill(GOAL);
  await page.getByRole('button', { name: 'Make a plan' }).click();
  await page.getByRole('link', { name: 'Set my limits' }).click();
  await page.getByRole('button', { name: 'Approve and go to sleep' }).click();
  await expect(page).toHaveURL(/\/tonight$/);
  await page.locator('[data-job="Utilities"]').click();
  await expect(page.getByTestId('call-note')).toBeVisible();
  await expectAccessible(page, 'The agent at work (with a call note)');
  await page.getByRole('link', { name: 'See the call plan' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Call them yourself');

  await expectAccessible(page, 'Call plan');
  await expectNoSidewaysScroll(page, 'Call plan at 390px');
  await page.setViewportSize({ width: 360, height: 800 });
  await expectNoSidewaysScroll(page, 'Call plan at 360px');
  await expectAccessible(page, 'Call plan at 360px');
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectNoSidewaysScroll(page, 'Call plan on a laptop');
  await expectAccessible(page, 'Call plan on a laptop');
  await page.setViewportSize({ width: 390, height: 900 });

  // Keyboard alone: type, tab to the button, press Enter.
  const box = page.getByLabel('What did the electricity company say?');
  await box.focus();
  await page.keyboard.type('Card 4242 4242 4242 4242 is on file.');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Save their answer' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('p[role="alert"]')).toContainText('I never store card, bank or ID numbers');
  await expectAccessible(page, 'Call plan (an answer was refused)');

  await box.fill('They accept a passport and I-20. It takes three working days.');
  await page.getByRole('button', { name: 'Save their answer' }).click();
  await expect(page.getByTestId('saved-answer')).toHaveCount(1);
  await expectAccessible(page, 'Call plan (an answer is saved)');
});
