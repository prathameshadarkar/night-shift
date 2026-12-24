// Accessibility checks (WCAG 2.1 A and AA) on the bank finder, in each of its states.
import { expect, test } from '@playwright/test';
import { advanceTo, expectAccessible, MOMENTS, resetExample } from './helpers';

test.beforeEach(async ({ request }) => {
  await resetExample(request);
});

test('bank finder: as it opens', async ({ page }) => {
  await page.goto('/banks');
  await expect(page.getByRole('heading', { level: 1, name: 'Banks near you' })).toBeVisible();
  await expectAccessible(page, 'bank finder');
});

test('bank finder: with more facts, the report form and a refused address showing', async ({ page }) => {
  await page.goto('/banks');
  for (const name of ['Harbor Street Bank', 'Union Ferry Bank', 'Northline Bank']) {
    await page.getByRole('button', { name: `More facts about ${name}` }).click();
  }
  await page.locator('[data-bank="northline"]').getByRole('button', { name: 'Add your report' }).click();
  await page.locator('[data-bank="northline"]').getByRole('button', { name: 'Send report' }).click();
  await expect(page.getByText('Say which documents you used.')).toBeVisible();
  await page.getByLabel('Where will you live?').fill('350 Jay Street, Brooklyn');
  await page.getByLabel('Where will you live?').press('Enter');
  await expect(page.getByText(/That looks like a street address/)).toBeVisible();
  await expectAccessible(page, 'bank finder, everything open');
});

test('bank finder: after the branch has answered', async ({ page, request }) => {
  await advanceTo(request, MOMENTS.morning);
  await page.goto('/banks');
  await expect(page.getByText(/Confirmed by the branch on July 16/)).toBeVisible();
  await page.getByRole('button', { name: 'More facts about Harbor Street Bank' }).click();
  await expectAccessible(page, 'bank finder, confirmed by the branch');
});

test('bank finder: on a 360px phone and on a laptop', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/banks');
  await expectAccessible(page, 'bank finder at 360px');
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/banks');
  await expectAccessible(page, 'bank finder on a laptop');
});

test('bank finder: every control can be reached and used from the keyboard', async ({ page }) => {
  await page.goto('/banks');
  await page.getByLabel('Where will you live?').focus();
  const reached: string[] = [];
  for (let i = 0; i < 14; i++) {
    await page.keyboard.press('Tab');
    reached.push(await page.evaluate(() => (document.activeElement?.textContent ?? '').replace(/\s+/g, ' ').trim()));
  }
  for (const name of ['Show banks near this area', 'Nearest', 'Lowest fee', 'No SSN', 'More facts about Harbor Street Bank', 'Ask them tonight', 'More facts about Union Ferry Bank', 'More facts about Northline Bank']) {
    expect(reached, `Tab should reach "${name}"`).toContain(name);
  }
  // The disclosure opens from the keyboard.
  await page.getByRole('button', { name: 'More facts about Northline Bank' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Fewer facts about Northline Bank' })).toHaveAttribute('aria-expanded', 'true');
});
