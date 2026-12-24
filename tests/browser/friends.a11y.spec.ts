// Accessibility checks (WCAG 2.1 A and AA) on the screens for a plan with friends:
// the setup screen, the link screen, the public page in each state a friend can
// land in, and the result screen with and without something that needs her.
import { expect, test, type Browser, type Page } from '@playwright/test';
import { expectAccessible, expectNoSidewaysScroll, resetExample } from './helpers';

const GOAL = 'Work out who can meet me at the airport on August 10, and where I can leave my bags.';

async function friendPage(browser: Browser, student: Page, width = 390): Promise<Page> {
  const context = await browser.newContext({ baseURL: new URL(student.url()).origin, viewport: { width, height: 900 }, reducedMotion: 'reduce' });
  return context.newPage();
}

test.beforeEach(async ({ request }) => {
  await resetExample(request);
});

test('plan with friends: setup, link, the public page and the result screen', async ({ page, browser }) => {
  // The setup screen, empty and with a message showing.
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(`/friends/new?playbook=arrival&goal=${encodeURIComponent(GOAL)}`);
  await expect(page.getByRole('heading', { name: 'Arrival', level: 1 })).toBeVisible();
  await expectAccessible(page, 'friends setup');
  await expectNoSidewaysScroll(page, 'friends setup at 360px');
  await page.getByLabel(/^What should I sort out/).fill('');
  await page.getByRole('button', { name: 'Make my link' }).click();
  await expect(page.locator('p[role="alert"]')).toHaveText('Say what you want sorted out first.');
  await expectAccessible(page, 'friends setup, with a message');

  // The keyboard alone is enough to make the link.
  await page.getByLabel(/^What should I sort out/).fill(GOAL);
  await page.getByLabel(/^Arrival airport/).fill('JFK, New York');
  await page.getByLabel(/^Flight details/).fill('Flight AI 119, landing 6:40 AM at Terminal 4');
  await page.getByRole('radio', { name: /^Settle on the first friend who says yes/ }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('radio', { name: 'Settle nothing. Just tell me who said yes.' })).toBeChecked();
  await page.keyboard.press('ArrowUp');
  await expect(page.getByRole('radio', { name: /^Settle on the first friend who says yes/ })).toBeChecked();
  await page.getByRole('button', { name: 'Make my link' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Your link for friends' })).toBeVisible();
  await expectAccessible(page, 'friends link screen');
  await expectNoSidewaysScroll(page, 'friends link screen at 360px');
  const path = new URL(await page.getByTestId('link-url').inputValue()).pathname;

  // The public page: before starting, on a question, and finished with a plan.
  const rohan = await friendPage(browser, page, 360);
  await rohan.goto(path);
  await expect(rohan.getByRole('heading', { name: 'Before you start' })).toBeVisible();
  await expectAccessible(rohan, 'friends link page, before starting');
  await expectNoSidewaysScroll(rohan, 'friends link page, before starting, at 360px');
  await rohan.getByLabel('Your first name').fill('Rohan');
  await rohan.getByRole('button', { name: 'Start' }).click();
  await expect(rohan.getByText('Question 1 of 2')).toBeVisible();
  await expectAccessible(rohan, 'friends link page, on a question');
  // Arrow keys move between the answers, Enter goes on.
  await rohan.getByRole('radio', { name: 'Yes, I can', exact: true }).focus();
  await rohan.keyboard.press('Space');
  await rohan.keyboard.press('Enter');
  await expect(rohan.getByText('Question 2 of 2')).toBeVisible();
  await rohan.getByRole('radio', { name: 'No', exact: true }).check();
  await rohan.getByRole('button', { name: 'Next' }).click();
  await expect(rohan.getByTestId('page-plan')).toHaveText('Rohan is meeting Asha at the airport on August 10.');
  await expectAccessible(rohan, 'friends link page, finished with a plan');
  await expectNoSidewaysScroll(rohan, 'friends link page, finished, at 360px');

  // The result screen with a plan, at phone and laptop widths.
  await page.getByRole('link', { name: 'See who answered' }).click();
  await expect(page.getByTestId('plan')).toHaveText('Rohan is meeting you at the airport on August 10.');
  await expectAccessible(page, 'friends result, with a plan');
  await expectNoSidewaysScroll(page, 'friends result at 360px');
  await page.setViewportSize({ width: 1280, height: 800 });
  await expectAccessible(page, 'friends result, with a plan, on a laptop');
  await page.setViewportSize({ width: 360, height: 800 });

  // He drops out by keyboard. The page says the answers are updated, and her screen says it needs her.
  await rohan.getByRole('radio', { name: 'Yes, I can', exact: true }).focus();
  await rohan.keyboard.press('ArrowDown');
  await expect(rohan.getByRole('radio', { name: "No, I can't", exact: true })).toBeChecked();
  await rohan.keyboard.press('Enter');
  await expect(rohan.getByRole('status')).toHaveText('Your answers are updated. The plan above is the latest.');
  await expectAccessible(rohan, 'friends link page, after changing an answer');
  await page.reload();
  await expect(page.getByTestId('needs-you')).toBeVisible();
  await expectAccessible(page, 'friends result, needing her');
  await expectNoSidewaysScroll(page, 'friends result, needing her, at 360px');
});
