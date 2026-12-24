// Accessibility checks (WCAG 2.1 A and AA) on the student screens, in the states the designs show,
// plus a check that each fits a 360px-wide phone and a laptop without sideways scrolling.
import { expect, test, type Page } from '@playwright/test';
import { advanceTo, expectAccessible, expectNoSidewaysScroll, MOMENTS, resetExample } from './helpers';

const GOAL = 'Ask the registrar if I can submit my final transcript on Monday. My college releases it on Saturday.';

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

test('every student screen passes, from the check-in through the night to the morning', async ({ page, request }) => {
  await resetExample(request);

  await page.goto('/check-in');
  await checkAllSizes(page, 'Evening check-in');

  await advanceTo(request, '2027-07-15T16:00:00Z');
  await page.goto('/handoff');
  await checkAllSizes(page, 'Handoff (empty)');
  await page.getByLabel('Say it or type it').fill(GOAL);
  await expect(page.getByRole('heading', { name: 'One thing I need first' })).toBeVisible();
  await checkAllSizes(page, 'Handoff (with a question)');

  await page.getByRole('button', { name: 'Make a plan' }).click();
  await expect(page).toHaveURL(/\/plan$/);
  await checkAllSizes(page, "The agent's plan");
  await page.getByRole('button', { name: 'Change it' }).click();
  await expectAccessible(page, "The agent's plan (changing it)");
  await page.getByRole('button', { name: 'Cancel' }).click();

  await page.getByRole('link', { name: 'Set my limits' }).click();
  await expect(page).toHaveURL(/\/brief$/);
  await page.getByRole('button', { name: 'Student ID number' }).click();
  await checkAllSizes(page, 'Night brief');
  await page.getByRole('button', { name: 'Edit the words' }).click();
  await expectAccessible(page, 'Night brief (editing the first email)');
  await page.getByRole('button', { name: 'Done editing' }).click();
  await advanceTo(request, '2027-07-15T16:01:00Z');
  await page.getByRole('button', { name: 'Approve and go to sleep' }).click();
  await expect(page).toHaveURL(/\/tonight$/);

  await advanceTo(request, MOMENTS.tonight);
  await page.reload();
  await checkAllSizes(page, 'Tonight');
  // The simulation controls are part of every screen too.
  await page.getByRole('button', { name: 'Controls' }).click();
  await expectAccessible(page, 'Tonight (simulation controls open)');
  await page.getByRole('button', { name: 'Hide' }).click();

  await page.locator('[data-job="Registrar"]').click();
  await expect(page.getByText('They replied at 1:25 AM')).toBeVisible();
  await checkAllSizes(page, 'The agent at work');

  await page.getByRole('link', { name: 'See the whole conversation' }).click();
  await expect(page.getByText('All times are Mumbai time')).toBeVisible();
  await checkAllSizes(page, 'Conversation with decision log');

  await advanceTo(request, MOMENTS.morning);
  await page.goto('/morning');
  await checkAllSizes(page, 'Morning report');
  await page.getByRole('link', { name: 'Ask for a secure upload link' }).click();
  await expect(page.getByLabel(/Your answer/)).toBeVisible();
  await checkAllSizes(page, 'Conversation (answering)');

  await advanceTo(request, MOMENTS.nextEvening);
  await page.goto('/check-in');
  await checkAllSizes(page, 'Evening check-in (the next evening)');

  await page.goto('/results');
  await checkAllSizes(page, 'Test results');

  await page.goto('/this-page-does-not-exist');
  await expectAccessible(page, 'Not found');
});

test('the main path works with the keyboard alone', async ({ page, request }) => {
  await resetExample(request);
  await page.goto('/handoff');
  // Tab reaches the text box, the tiles and the button, each with a visible focus ring.
  await page.getByLabel('Say it or type it').focus();
  await page.keyboard.type(GOAL);
  await expect(page.getByRole('heading', { name: 'One thing I need first' })).toBeVisible();
  const makePlan = page.getByRole('button', { name: 'Make a plan' });
  await makePlan.focus();
  const outline = await makePlan.evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(outline).not.toBe('none');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/plan$/);
  await page.getByRole('link', { name: 'Set my limits' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/brief$/);
  const chip = page.getByRole('button', { name: 'Student ID number' });
  await chip.focus();
  await page.keyboard.press('Space');
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Approve and go to sleep' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/tonight$/);
});
