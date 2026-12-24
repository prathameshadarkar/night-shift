// The bank finder (designed screen 11) in a real browser, on the example night.
import { expect, test, type Page } from '@playwright/test';
import { advanceTo, expectNoSidewaysScroll, MOMENTS, resetExample } from './helpers';

const card = (page: Page, id: string) => page.locator(`[data-bank="${id}"]`);
const order = (page: Page) => page.locator('[data-testid="bank-list"] h2').allTextContents();
const FOOTER = 'Sample banks. We compare facts and never rank a "best" bank. Banks can\'t pay to appear.';

test.beforeEach(async ({ request }) => {
  await resetExample(request);
});

test('before the night: the gap says "Not confirmed" and nothing is invented', async ({ page }) => {
  await page.goto('/banks');
  await expect(page.getByRole('heading', { level: 1, name: 'Banks near you' })).toBeVisible();
  await expect(page.getByLabel('Where will you live?')).toHaveValue('Downtown Brooklyn, 11201');
  expect(await order(page)).toEqual(['Harbor Street Bank', 'Union Ferry Bank', 'Northline Bank']);

  const harbor = card(page, 'harbor-street');
  await expect(harbor).toContainText('0.3 miles away');
  await expect(harbor).toContainText('None for students');
  await expect(harbor).toContainText('Not confirmed');
  await expect(harbor).toContainText('Fee from their website, July 2. No student reports yet.');
  await expect(harbor.getByRole('link', { name: /^Ask them tonight/ })).toBeVisible();

  await expect(card(page, 'union-ferry')).toContainText('$12, waived at $1,500');
  await expect(card(page, 'northline')).toContainText('Yes, in person only');
  await expect(card(page, 'northline').getByRole('link', { name: /^Ask them tonight/ })).toHaveCount(0);

  // The design's "3 student reports" and "Confirmed by the branch" must not appear until they are true.
  await expect(page.getByText('3 student reports')).toHaveCount(0);
  await expect(page.getByText('Confirmed by the branch')).toHaveCount(0);
  await expect(page.getByText('best bank', { exact: false })).toHaveCount(0);
  await expect(page.getByText(FOOTER)).toBeVisible();

  // The screen keeps the designed phone width and at least the designed height.
  const box = await page.locator('main[data-screen="banks"]').boundingBox();
  expect(box?.width).toBe(390);
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(970);
});

test('after the branch answers overnight: confirmed by the branch, with its own sentence', async ({ page, request }) => {
  await advanceTo(request, MOMENTS.morning);
  await page.goto('/banks');
  const harbor = card(page, 'harbor-street');
  await expect(harbor).toContainText('Yes, with passport and I-20');
  await expect(harbor).toContainText('Confirmed by the branch on July 16. Fee from their website, July 2. No student reports yet.');
  await expect(harbor.getByRole('link', { name: /^Ask them tonight/ })).toHaveCount(0);

  // Union Ferry never wrote, so it still has the gap and the button.
  await expect(card(page, 'union-ferry')).toContainText('Not confirmed');
  await expect(card(page, 'union-ferry').getByRole('link', { name: /^Ask them tonight/ })).toBeVisible();

  await harbor.getByRole('button', { name: 'More facts about Harbor Street Bank' }).click();
  await expect(harbor).toContainText('They wrote: “Yes, you can open a student account without a Social Security number.”');
  await expect(harbor.getByRole('link', { name: 'Read the conversation' })).toHaveAttribute('href', /^\/jobs\/job_[a-z0-9]+\/conversation$/);

  // With the answer in, "No SSN" puts Harbor Street first.
  await page.getByRole('button', { name: 'No SSN' }).click();
  expect(await order(page)).toEqual(['Harbor Street Bank', 'Northline Bank', 'Union Ferry Bank']);
});

test('the three sort buttons really sort, by mouse and by keyboard', async ({ page }) => {
  await page.goto('/banks');
  const nearest = page.getByRole('button', { name: 'Nearest' });
  const fee = page.getByRole('button', { name: 'Lowest fee' });
  const ssn = page.getByRole('button', { name: 'No SSN' });
  await expect(nearest).toHaveAttribute('aria-pressed', 'true');

  await fee.click();
  await expect(fee).toHaveAttribute('aria-pressed', 'true');
  await expect(nearest).toHaveAttribute('aria-pressed', 'false');
  expect(await order(page)).toEqual(['Harbor Street Bank', 'Northline Bank', 'Union Ferry Bank']);

  await ssn.focus();
  await page.keyboard.press('Enter');
  await expect(ssn).toHaveAttribute('aria-pressed', 'true');
  expect(await order(page)).toEqual(['Northline Bank', 'Harbor Street Bank', 'Union Ferry Bank']);

  await nearest.focus();
  await page.keyboard.press('Space');
  expect(await order(page)).toEqual(['Harbor Street Bank', 'Union Ferry Bank', 'Northline Bank']);
});

test('"Ask them tonight" starts a handoff about that bank and that fact', async ({ page }) => {
  await page.goto('/banks');
  await card(page, 'union-ferry').getByRole('link', { name: /^Ask them tonight/ }).click();
  await page.waitForURL(/\/handoff\?/);
  const url = new URL(page.url());
  expect(url.pathname).toBe('/handoff');
  expect(url.searchParams.get('playbook')).toBe('bank');
  expect(url.searchParams.get('goal')).toBe('Ask Union Ferry Bank if I can open a student account without a Social Security number.');
});

test('a street address is refused in the browser and never sent', async ({ page }) => {
  await page.goto('/banks');
  const sent: string[] = [];
  page.on('request', (r) => {
    if (`${r.url()} ${r.postData() ?? ''}`.includes('Jay')) sent.push(r.url());
  });
  const area = page.getByLabel('Where will you live?');
  await area.fill('350 Jay Street, Brooklyn');
  await area.press('Enter');
  await expect(page.getByText('That looks like a street address. I only need a neighbourhood or a ZIP code, so I did not keep it.')).toBeVisible();
  await expect(area).toHaveValue('Downtown Brooklyn, 11201');
  expect(new URL(page.url()).search).toBe('');
  expect(sent).toEqual([]);
});

test('a neighbourhood or a ZIP code changes the area, and other places say what is covered', async ({ page }) => {
  await page.goto('/banks');
  const area = page.getByLabel('Where will you live?');

  await area.fill('11205');
  await area.press('Enter');
  await page.waitForURL(/\/banks\?area=fort-greene$/);
  await expect(page.getByLabel('Where will you live?')).toHaveValue('Fort Greene, 11205');
  expect(await order(page)).toEqual(['Northline Bank', 'Harbor Street Bank', 'Union Ferry Bank']);
  await expect(card(page, 'northline')).toContainText('0.4 miles away');

  await page.getByLabel('Where will you live?').fill('Toronto');
  await page.getByLabel('Where will you live?').press('Enter');
  await expect(page.getByText("Canada isn't covered yet. So far the bank finder covers the United States only. You can still send a question to a bank there.")).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ask a bank a question' })).toHaveAttribute('href', '/handoff?playbook=bank');

  await page.getByLabel('Where will you live?').fill('Springfield');
  await page.getByLabel('Where will you live?').press('Enter');
  await expect(page.getByText("I don't have banks for that area. Tonight there are sample banks for Downtown Brooklyn (11201) and Fort Greene (11205) only.")).toBeVisible();
  // The list stays on the last area that was found.
  await expect(card(page, 'northline')).toContainText('0.4 miles away');
});

test('more facts: every fact has a source and a date, old ones say they may have changed', async ({ page }) => {
  await page.goto('/banks');
  const north = card(page, 'northline');
  const more = north.getByRole('button', { name: 'More facts about Northline Bank' });
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await more.click();
  await expect(north.getByRole('button', { name: 'Fewer facts about Northline Bank' })).toHaveAttribute('aria-expanded', 'true');
  await expect(north).toContainText('Sample data, invented for this demo. Not a real bank.');
  for (const label of ['ID accepted', 'Opening before you arrive', 'Minimum balance', 'Receiving money from abroad', 'Complaints', 'Branch']) {
    await expect(north.getByText(label, { exact: true })).toBeVisible();
  }
  await expect(north).toContainText('From their website, checked July 2, 2027.');
  await expect(north).toContainText('They wrote: “Customers without a Social Security number can open an account in person at any branch.”');
  await expect(north).toContainText('From their website, checked May 1, 2027. May have changed.');
  await expect(north).toContainText('(a sample link, not a real page)');
  await expect(north).toContainText('No data');
  await expect(north).toContainText('That is not the same as no complaints.');
  await expect(north).toContainText('No student reports yet.');

  // A fact with no source offers to ask, and that goes to a handoff too.
  const harbor = card(page, 'harbor-street');
  await harbor.getByRole('button', { name: 'More facts about Harbor Street Bank' }).click();
  await expect(harbor.getByRole('link', { name: 'Ask them tonight: Harbor Street Bank, receiving money from abroad' })).toHaveAttribute('href', /^\/handoff\?playbook=bank&goal=Ask%20Harbor%20Street%20Bank%20if%20I%20can%20receive%20money/);
});

test('student reports start empty, are counted with their date, and refuse account numbers', async ({ page }) => {
  await page.goto('/banks');
  const north = card(page, 'northline');
  await north.getByRole('button', { name: 'More facts about Northline Bank' }).click();
  await north.getByRole('button', { name: 'Add your report' }).click();
  await expect(north.getByLabel('Your school')).toHaveValue('Northfield University');
  await expect(north.getByLabel('Which branch')).toHaveValue('Atlantic Avenue');

  // An account number is refused and nothing is saved.
  await north.getByLabel('Documents you used').fill('Passport and visa');
  await north.getByLabel('How long it took').fill('40 minutes');
  await north.getByLabel(/Anything surprising/).fill('My account number is 004512345678.');
  await north.getByRole('button', { name: 'Send report' }).click();
  await expect(north.getByText('Leave out account, card and ID numbers. A report only says what happened.')).toBeVisible();
  await expect(north).toContainText('No student reports yet.');

  await north.getByLabel(/Anything surprising/).fill('They asked to see my visa as well.');
  await north.getByRole('button', { name: 'Send report' }).click();
  await expect(north.getByText('Thanks. Your report is saved.')).toBeVisible();
  await expect(north).toContainText('From their website, July 2. 1 student report.');
  await expect(north).toContainText('1 student report. Sent on July 15. With fewer than five, each one is shown on its own and nothing is added up.');
  await expect(north.getByRole('listitem')).toContainText('July 15, Northfield University');
  await expect(north.getByRole('listitem')).toContainText('Atlantic Avenue branch. Used: Passport and visa. Accepted. Took 40 minutes. Surprise: They asked to see my visa as well.');
  // The other banks still have none.
  await expect(card(page, 'harbor-street')).toContainText('No student reports yet.');
});

test('fits a 360px phone and a laptop', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/banks');
  await card(page, 'union-ferry').getByRole('button', { name: 'More facts about Union Ferry Bank' }).click();
  await card(page, 'union-ferry').getByRole('button', { name: 'Add your report' }).click();
  await expectNoSidewaysScroll(page, 'bank finder at 360px');
  await expect(card(page, 'union-ferry').getByRole('link', { name: /^Ask them tonight: Union Ferry Bank, without an ssn/i })).toBeVisible();

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/banks');
  await expectNoSidewaysScroll(page, 'bank finder on a laptop');
  const box = await page.locator('main[data-screen="banks"]').boundingBox();
  expect(box?.width).toBe(390);
  await expect(page.getByText(FOOTER)).toBeVisible();
});
