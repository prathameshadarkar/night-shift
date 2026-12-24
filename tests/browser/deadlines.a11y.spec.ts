// Accessibility checks (WCAG 2.1 A and AA) on the Deadlines screen: empty, with a find that still
// has questions, and with a find that is ready to save. At 390px, 360px and laptop width.
import { expect, test, type Page } from '@playwright/test';
import { expectAccessible, expectNoSidewaysScroll, resetExample } from './helpers';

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

test('the Deadlines screen passes in every state', async ({ page, request }) => {
  await resetExample(request);
  await page.goto('/deadlines');
  await expect(page.locator('[data-deadline]')).toHaveCount(2);
  await checkAllSizes(page, 'Deadlines');

  // A find with every kind of question open: order, year, time and zone.
  await page.getByLabel('Paste the email').fill('Hello,\n\nPlease return the signed form by 03/04. Your housing deposit is due on Friday, July 23 at 5 PM IST.\n\nApplications close at midnight on July 31, 2027 (Pacific Time).');
  await page.getByRole('button', { name: 'Find the deadlines' }).click();
  await expect(page.locator('[data-found]')).toHaveCount(3);
  await checkAllSizes(page, 'Deadlines (questions open)');

  // Ready to save.
  const second = page.locator('[data-found]').nth(1);
  await second.getByRole('button', { name: '2027', exact: true }).click();
  // "IST" is three zones. India is offered under the student's own name for it.
  await expect(second.getByText('“IST” is used for more than one time zone. Which one?')).toBeVisible();
  await second.getByRole('button', { name: 'Mumbai time' }).click();
  await expect(second.locator('[data-both]')).toBeVisible();
  await checkAllSizes(page, 'Deadlines (ready to save)');

  // Changing a saved one.
  await page.locator('[data-deadline="Insurance waiver"]').getByRole('button', { name: 'Change the date' }).click();
  await expectAccessible(page, 'Deadlines (changing a date)');
});

test('the screen works with the keyboard alone', async ({ page, request }) => {
  await resetExample(request);
  await page.goto('/deadlines');
  await page.getByLabel('Paste the email').focus();
  await page.keyboard.type('Payment is due July 28, 2027 at 3 PM ET.');
  await page.getByRole('button', { name: 'Find the deadlines' }).focus();
  await page.keyboard.press('Enter');
  const card = page.locator('[data-found]');
  await expect(card.locator('[data-both]')).toContainText('Wednesday 3 PM New York = Thursday 12:30 AM Mumbai');
  const save = card.getByRole('button', { name: 'Save this deadline' });
  await save.focus();
  expect(await save.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe('none');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Saved: Payment.')).toBeVisible();
  await expect(page.locator('[data-deadline="Payment"]')).toHaveCount(1);
});
