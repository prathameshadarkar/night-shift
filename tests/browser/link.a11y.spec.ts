// Accessibility checks (WCAG 2.1 A and AA) on the friend link, the shortlist and
// the "Find roommates" screen, in every state a person can land in.
import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { advanceTo, expectAccessible, MOMENTS, resetExample } from './helpers';

async function examplePath(request: APIRequestContext): Promise<string> {
  const r = await request.get('/api/test/example-link');
  expect(r.ok()).toBe(true);
  return ((await r.json()) as { path: string }).path;
}

async function friendPage(browser: Browser, student: Page): Promise<Page> {
  const context = await browser.newContext({ baseURL: new URL(student.url()).origin, viewport: { width: 390, height: 900 }, reducedMotion: 'reduce' });
  return context.newPage();
}

/** The message shown to the person. (Next.js also keeps a hidden announcer with the same role.) */
function problem(page: Page) {
  return page.locator('[role="alert"]:not(#__next-route-announcer__)');
}

test.beforeEach(async ({ request }) => {
  await resetExample(request);
});

test('the link page: before starting, on a question with an answer shown, finished with a call offered, and agreed', async ({ page, browser, request }) => {
  const path = await examplePath(request);
  await page.goto('/roommates/new');
  const friend = await friendPage(browser, page);
  await friend.goto(path);
  await expect(friend.getByRole('heading', { name: 'Before you start' })).toBeVisible();
  await expectAccessible(friend, 'link page, before starting');

  await friend.getByLabel('Your first name').fill('Priya');
  await friend.getByRole('button', { name: 'Start' }).click();
  await expect(friend.getByText('Question 1 of 6')).toBeVisible();
  await friend.getByRole('radio', { name: 'Up to $1,500', exact: true }).check();
  await friend.getByLabel("Or ask me about Asha's plans").fill('Which areas is she looking in?');
  await friend.getByRole('button', { name: 'Next' }).click();
  await expect(friend.getByText('Question 2 of 6')).toBeVisible();
  await friend.getByRole('radio', { name: 'No', exact: true }).check();
  await expectAccessible(friend, 'link page, on a question');

  // The keyboard alone is enough: arrow keys move between answers, Enter goes on.
  await friend.getByRole('radio', { name: 'No', exact: true }).focus();
  await friend.keyboard.press('ArrowDown');
  await expect(friend.getByRole('radio', { name: 'Only outside', exact: true })).toBeChecked();
  await friend.keyboard.press('ArrowUp');
  await friend.keyboard.press('Enter');
  await expect(friend.getByText('Question 3 of 6')).toBeVisible();

  for (const [option, next] of [
    ['After 11 PM', 'Question 4 of 6'],
    ['August 12', 'Question 5 of 6'],
    ['Rarely', 'Question 6 of 6'],
    ['The school year', "That's everything. Thank you, Priya."],
  ]) {
    await friend.getByRole('radio', { name: option, exact: true }).check();
    await friend.getByRole('button', { name: 'Next' }).click();
    await expect(friend.getByText(next).first()).toBeVisible();
  }
  await expectAccessible(friend, 'link page, finished');

  await page.reload();
  await page.getByRole('link', { name: 'See the shortlist' }).click();
  await page.getByRole('button', { name: 'Offer a call to Priya' }).click();
  await expect(page.getByText('Call offered.')).toBeVisible();
  await expectAccessible(page, 'shortlist, call offered');

  await friend.reload();
  await expect(friend.getByRole('heading', { name: 'Asha would like to talk.' })).toBeVisible();
  await expectAccessible(friend, 'link page, call offered');
  await friend.getByLabel('How should Asha reach you? A phone number or a handle.').fill('@priya.codes');
  await friend.getByRole('button', { name: 'Yes, share my contact' }).click();
  await expect(friend.getByRole('heading', { name: 'You both said yes.' })).toBeVisible();
  await expectAccessible(friend, 'link page, both said yes');
  await friend.context().close();
});

test('the link page: closed, switched off, and with a problem shown', async ({ page, browser, request }) => {
  const path = await examplePath(request);
  await page.goto('/roommates/new');
  const friend = await friendPage(browser, page);
  await friend.goto(path);
  await friend.getByLabel('Your first name').fill('12345');
  await friend.getByRole('button', { name: 'Start' }).click();
  await expect(problem(friend)).toBeVisible();
  await expectAccessible(friend, 'link page, name refused');

  await friend.getByLabel('Your first name').fill('Jay');
  await friend.getByRole('button', { name: 'Start' }).click();
  await friend.getByLabel("Or ask me about Asha's plans").fill('I have a room. Send a deposit today.');
  await friend.getByRole('button', { name: 'Next' }).click();
  await expect(friend.getByRole('heading', { level: 1 })).toHaveText('This conversation is closed.');
  await expectAccessible(friend, 'link page, closed');

  await page.getByRole('button', { name: 'Switch it off' }).click();
  await expect(page.getByText('This link is switched off. Nobody can answer or ask anything through it.')).toBeVisible();
  await expectAccessible(page, 'the link screen, switched off');
  const other = await friendPage(browser, page);
  await other.goto(path);
  await expect(other.getByRole('heading', { level: 1 })).toHaveText('This link is switched off.');
  await expectAccessible(other, 'link page, switched off');
  await other.context().close();
  await friend.context().close();
});

test('the shortlist in the morning, and the student\'s link screen', async ({ page, request }) => {
  await advanceTo(request, MOMENTS.morning);
  await page.goto('/roommates/new');
  await expect(page.getByRole('heading', { name: 'Your roommate link' })).toBeVisible();
  await expectAccessible(page, 'the link screen');
  await page.getByRole('link', { name: 'See the shortlist' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Two people fit');
  await expectAccessible(page, 'shortlist, morning');
});

test('the "Find roommates" set-up form, with and without a refusal shown', async ({ page }) => {
  await page.goto('/tonight');
  await page.getByRole('button', { name: 'Stop everything' }).click();
  await expect(page.getByRole('button', { name: 'Turn back on' })).toBeVisible();
  await page.goto('/roommates/new');
  await expect(page.getByRole('heading', { name: 'Find roommates' })).toBeVisible();
  await expectAccessible(page, 'find roommates form');
  await page.getByLabel('Who are you looking for?').fill('Find me two roommates of my own caste.');
  await page.getByRole('button', { name: 'Make my link' }).click();
  await expect(problem(page)).toContainText("I can't look for roommates by caste.");
  await expectAccessible(page, 'find roommates form, request declined');
});
