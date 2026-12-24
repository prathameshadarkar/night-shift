// Accessibility checks (WCAG 2.1 A and AA) on "My facts and limits", in each of its states,
// at 390px, on a 360px phone and on a laptop.
import { expect, test } from '@playwright/test';
import { expectAccessible, expectNoSidewaysScroll, resetExample } from './helpers';

test.beforeEach(async ({ request }) => {
  await resetExample(request);
});

test('my facts and limits: as it opens, at every size', async ({ page }) => {
  await page.goto('/facts');
  await expect(page.getByRole('heading', { level: 1, name: 'My facts and limits' })).toBeVisible();
  await expectAccessible(page, 'my facts and limits');
  await expectNoSidewaysScroll(page, 'my facts and limits at 390px');
  await page.setViewportSize({ width: 360, height: 800 });
  await expectNoSidewaysScroll(page, 'my facts and limits at 360px');
  await expectAccessible(page, 'my facts and limits at 360px');
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectNoSidewaysScroll(page, 'my facts and limits on a laptop');
  await expectAccessible(page, 'my facts and limits on a laptop');
});

test('my facts and limits: with everything open and a refusal showing', async ({ page }) => {
  await page.goto('/facts');
  await page.getByRole('button', { name: 'Change Program' }).click();
  await page.getByRole('button', { name: 'Delete Phone number' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Passport number');
  await page.getByLabel('The fact', { exact: true }).fill('K7302915');
  await page.getByRole('button', { name: 'Save this fact' }).click();
  await expect(page.getByRole('alert').filter({ hasText: /I don't store passport/ })).toBeVisible();
  for (const id of ['university-office', 'bank', 'roommates']) await page.locator(`[data-playbook="${id}"] summary`).click();
  await page.getByLabel('Your time zone').fill('Mars/Olympus');
  await page.getByRole('button', { name: 'Save these settings' }).click();
  await expect(page.getByRole('alert').filter({ hasText: /not a time zone I know/ })).toBeVisible();
  await page.getByRole('button', { name: 'Delete everything' }).click();
  await expect(page.getByRole('button', { name: 'Yes, delete everything' })).toBeVisible();
  await expectAccessible(page, 'my facts and limits, everything open');
  await page.setViewportSize({ width: 360, height: 800 });
  await expectNoSidewaysScroll(page, 'my facts and limits, everything open, at 360px');
  await expectAccessible(page, 'my facts and limits, everything open, at 360px');
});

test('my facts and limits: after everything was deleted', async ({ page }) => {
  await page.goto('/facts');
  await page.getByRole('button', { name: 'Delete everything' }).click();
  await page.getByRole('button', { name: 'Yes, delete everything' }).click();
  await expect(page.getByText(/^Deleted \d+ jobs/)).toBeVisible();
  await expectAccessible(page, 'my facts and limits, empty');
});

test('my facts and limits: every control can be reached and used from the keyboard', async ({ page }) => {
  await page.goto('/facts');
  // Add a fact without touching the mouse.
  await page.getByLabel('Name', { exact: true }).focus();
  await page.keyboard.type('Favourite area');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Fort Greene');
  await page.keyboard.press('Tab'); // the kind picker
  await page.keyboard.press('Tab'); // the save button
  const save = page.getByRole('button', { name: 'Save this fact' });
  await expect(save).toBeFocused();
  const outline = await save.evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(outline).not.toBe('none');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-fact="favourite_area"]')).toContainText('Fort Greene');
  // Change the pronoun with the arrow keys.
  await page.getByRole('radio', { name: 'she' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'he', exact: true })).toBeChecked();
  // Open a kind of job with the keyboard.
  const summary = page.locator('[data-playbook="bank"] summary');
  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-playbook="bank"]')).toContainText('Anything about fees, deposits or balances');
});
