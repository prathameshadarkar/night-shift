// Accessibility checks (WCAG 2.1 A and AA) on Demo night at its designed width, on a phone
// and on a 360px phone, in each state the page can be in.
import { expect, test, type Page } from '@playwright/test';
import { expectAccessible, expectNoSidewaysScroll } from './helpers';

const SIZES = [
  { name: '1280px', width: 1280, height: 1070 },
  { name: '390px', width: 390, height: 900 },
  { name: '360px', width: 360, height: 800 },
];

async function checkAllSizes(page: Page, state: string): Promise<void> {
  for (const size of SIZES) {
    await page.setViewportSize({ width: size.width, height: size.height });
    await expectAccessible(page, `Demo night (${state}) at ${size.name}`);
    await expectNoSidewaysScroll(page, `Demo night (${state}) at ${size.name}`);
  }
  await page.setViewportSize({ width: 1280, height: 1070 });
}

test.describe('Demo night, as a visitor first sees it', () => {
  test.use({ viewport: { width: 1280, height: 1070 }, reducedMotion: 'no-preference' });

  test('passes at 1:35 AM, at the start, in the pink of the evening and at the end of the night', async ({ page }) => {
    await page.goto('/demo');
    await expect(page.getByTestId('mumbai-clock')).toHaveText('1:35 AM');
    await checkAllSizes(page, 'opening view');

    const slider = page.getByLabel('Drag through the night');
    await slider.focus();
    await page.keyboard.press('Home');
    await expect(page.getByTestId('mumbai-clock')).toHaveText('9:30 PM');
    await checkAllSizes(page, 'start of the night');

    // The sky turns at minute 450 and again at 520. Check the text on each colour.
    await page.keyboard.press('End');
    for (let i = 0; i < 90; i++) await page.keyboard.press('ArrowLeft');
    await expect(page.getByTestId('mumbai-clock')).toHaveText('5:30 AM');
    await checkAllSizes(page, 'sunset in New York');

    await page.keyboard.press('End');
    await expect(page.locator('[data-event="done"]')).toBeVisible();
    await checkAllSizes(page, 'end of the night');
  });

  test('passes for the bank and roommate nights, and after a limit is changed', async ({ page }) => {
    await page.goto('/demo');
    const slider = page.getByLabel('Drag through the night');
    await slider.focus();
    await page.keyboard.press('End');

    await page.getByRole('button', { name: /Bank account/ }).click();
    await expect(page.locator('[data-event="done"]')).toContainText('Bank visit booked.');
    await checkAllSizes(page, 'bank');

    await page.getByRole('button', { name: /Find roommates/ }).click();
    await expect(page.locator('[data-event="done"]')).toContainText('Two people fit.');
    await checkAllSizes(page, 'roommates');

    await page.getByRole('button', { name: 'No smoking is a must-have' }).click();
    await expect(page.getByRole('button', { name: 'No smoking is a must-have' })).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('demo-status')).toHaveText('');
    await checkAllSizes(page, 'roommates with a limit switched off');
  });
});

test('Demo night passes with reduced motion, where the whole night is shown at once', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1070 });
  await page.goto('/demo');
  await expect(page.getByTestId('play')).toHaveText('Start again');
  await checkAllSizes(page, 'reduced motion');
});
