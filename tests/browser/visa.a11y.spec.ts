// Accessibility checks (WCAG 2.1 A and AA) on the visa reminders screen, in each of its
// states, at 390px, on a 360px phone and on a laptop.
import { expect, test } from '@playwright/test';
import { expectAccessible, expectNoSidewaysScroll, resetExample } from './helpers';

test.beforeEach(async ({ request }) => {
  await resetExample(request);
});

test('visa reminders: as it opens, at every size', async ({ page }) => {
  await page.goto('/visa');
  await expect(page.getByRole('heading', { level: 1, name: 'Visa reminders' })).toBeVisible();
  await expectAccessible(page, 'visa reminders');
  await expectNoSidewaysScroll(page, 'visa reminders at 390px');
  await page.setViewportSize({ width: 360, height: 800 });
  await expectNoSidewaysScroll(page, 'visa reminders at 360px');
  await expectAccessible(page, 'visa reminders at 360px');
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectNoSidewaysScroll(page, 'visa reminders on a laptop');
  await expectAccessible(page, 'visa reminders on a laptop');
});

test('visa reminders: with alerts, ticks, dates and a refusal showing', async ({ page }) => {
  await page.goto('/visa');
  await page.getByLabel('Consulate (sample list)').selectOption('mumbai');
  await page.getByRole('button', { name: 'Follow this consulate' }).click();
  const play = page.getByRole('button', { name: 'Play the next example update' });
  for (let i = 1; i <= 4; i++) {
    await play.click();
    await expect(page.getByTestId('examples-played')).toHaveText(`${i} of 6 example updates played.`);
  }
  await expect(page.getByTestId('alerts').locator('li')).toHaveCount(3);
  await expect(page.getByTestId('page-notice')).toBeVisible();
  await page.getByRole('checkbox', { name: '1. Get your Form I-20' }).check();

  await page.getByLabel('What is it for').selectOption('program_start');
  await page.getByLabel('Date', { exact: true }).fill('2027-08-23');
  await page.getByLabel('Time, if any').fill('09:00');
  await page.getByLabel('Where it happens').selectOption('their');
  await page.getByRole('button', { name: 'Save this date' }).click();
  await expect(page.locator('[data-date="Program start"]')).toBeVisible();
  await page.getByLabel('Date', { exact: true }).fill('2027-03-14');
  await page.getByLabel('Time, if any').fill('02:30');
  await page.getByRole('button', { name: 'Save this date' }).click();
  await expect(page.getByRole('alert').filter({ hasText: /does not exist in New York/ })).toBeVisible();

  await expectAccessible(page, 'visa reminders, in use');
  await page.setViewportSize({ width: 360, height: 800 });
  await expectNoSidewaysScroll(page, 'visa reminders, in use, at 360px');
  await expectAccessible(page, 'visa reminders, in use, at 360px');
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectNoSidewaysScroll(page, 'visa reminders, in use, on a laptop');
  await expectAccessible(page, 'visa reminders, in use, on a laptop');
});

test('visa reminders: the checklist and the example updates work from the keyboard', async ({ page }) => {
  await page.goto('/visa');
  // A list box is chosen from by typing the first letters of the name, the same on every computer.
  // (On a Mac the arrow keys open the list first, so they are not used here.)
  await page.getByLabel('Consulate (sample list)').focus();
  await page.keyboard.type('Mum');
  await expect(page.getByLabel('Consulate (sample list)')).toHaveValue('mumbai');
  const follow = page.getByRole('button', { name: 'Follow this consulate' });
  await follow.focus();
  const outline = await follow.evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(outline).not.toBe('none');
  await page.keyboard.press('Enter');
  await expect(page.getByText(/Following Mumbai/)).toBeVisible();

  const play = page.getByRole('button', { name: 'Play the next example update' });
  await play.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('examples-played')).toHaveText('1 of 6 example updates played.');

  const first = page.getByRole('checkbox', { name: '1. Get your Form I-20' });
  await first.focus();
  await page.keyboard.press('Space');
  await expect(first).toBeChecked();
  await expect(page.getByText('1 of 7 ticked.')).toBeVisible();
});
