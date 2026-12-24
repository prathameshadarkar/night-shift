// Visa reminders: the checklist, the student's dates in their own time, and the
// wait-time alerts played from six invented example updates. Reminders only.
import { expect, test } from '@playwright/test';
import { resetExample } from './helpers';

const CHECKED = ['https://studyinthestates.dhs.gov/students', 'https://www.ice.gov/sevis/i901', 'https://www.fmjfee.com/i901fee/index.html'];

test.beforeEach(async ({ request }) => {
  await resetExample(request);
});

test('it says plainly what it is not', async ({ page }) => {
  await page.goto('/visa');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Visa reminders');
  await expect(page.getByText('Reminders only.')).toBeVisible();
  await expect(page.getByText("I can't show live interview slots. They appear only inside the government's booking site, and I never log in to it, refresh it or book on it.")).toBeVisible();
  await expect(page.getByText('Official wait times are monthly estimates, not open appointments.')).toBeVisible();
  await expect(page.getByText("This is a checklist and reminders, not advice. Questions go to your university's international office.")).toBeVisible();
  await expect(page.getByText(/Sample list: seven consulates in two countries/)).toBeVisible();
  await expect(page.getByText('Example data.')).toBeVisible();
  // It never asks for a login of any kind.
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await expect(page.getByLabel(/password|login|username/i)).toHaveCount(0);
  // Before a consulate is picked there is nothing to play.
  await expect(page.getByText('Pick a consulate above and I will tell you when its wait time changes.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play the next example update' })).toHaveCount(0);
});

test('wait-time alerts: one alert for each change, with the update date and source, and nothing twice', async ({ page }) => {
  await page.goto('/visa');
  await page.getByLabel('Consulate (sample list)').selectOption('mumbai');
  await page.getByLabel('Visa type (sample list)').selectOption('F-1');
  await page.getByRole('button', { name: 'Follow this consulate' }).click();
  await expect(page.getByText('Following Mumbai and the other consulates in India, for F-1, student.')).toBeVisible();
  await expect(page.getByText('No changes so far.')).toBeVisible();
  await expect(page.getByTestId('examples-played')).toHaveText('0 of 6 example updates played.');

  const play = page.getByRole('button', { name: 'Play the next example update' });
  await play.click();
  await expect(page.getByText('Example update 1 of 6: the first one I have read. There is nothing to compare it with yet, so there is no alert.')).toBeVisible();
  await play.click();
  await expect(page.getByText('Example update 2 of 6: nothing changed, so there is no alert.')).toBeVisible();
  await expect(page.getByText('No changes so far.')).toBeVisible();

  await play.click();
  await expect(page.getByText('Example update 3 of 6: 1 change, listed above.')).toBeVisible();
  const alerts = page.getByTestId('alerts').locator('li');
  await expect(alerts).toHaveCount(1);
  await expect(alerts.first()).toContainText('Mumbai went from 4 months to 2 (example).');
  await expect(alerts.first()).toContainText('Official monthly estimate, not a live slot. Update dated April 1, 2027. Source: Example wait-time table (invented numbers).');

  await play.click();
  await expect(alerts).toHaveCount(3);
  await expect(page.getByText('New Delhi went from 5 months to 3 (example).')).toBeVisible();
  await expect(page.getByText('Chennai went from 3 months to 4 (example).')).toBeVisible();
  // The followed page "changed" in the fourth example month. The notice only points at the page.
  await expect(page.getByTestId('page-notice')).toContainText('This page changed (example).');
  await expect(page.getByRole('link', { name: /Read it here/ })).toHaveAttribute('href', CHECKED[0]);

  await play.click();
  await expect(page.getByText('Example update 5 of 6: nothing changed, so there is no alert.')).toBeVisible();
  await expect(alerts).toHaveCount(3);
  await play.click();
  await expect(alerts).toHaveCount(5);
  await expect(page.getByText('Mumbai went from 2 months to 3 (example).')).toBeVisible();
  await expect(page.getByText('Hyderabad went from 4 months to 3 (example).')).toBeVisible();
  // Nothing about another country, and nothing left to play.
  await expect(page.getByText(/Lagos|Abuja/).and(page.locator('[data-testid="alerts"] *'))).toHaveCount(0);
  await expect(page.getByTestId('examples-played')).toHaveText('6 of 6 example updates played.');
  await expect(play).toHaveCount(0);

  await page.reload();
  await expect(page.getByTestId('alerts').locator('li')).toHaveCount(5);
  for (const text of await page.getByTestId('alerts').locator('li strong').allTextContents()) expect(text).toContain('(example)');
});

test('the checklist keeps its ticks, and only links to pages that were checked', async ({ page }) => {
  await page.goto('/visa');
  const steps = page.locator('[data-step]');
  await expect(steps).toHaveCount(7);
  await expect(steps.nth(0)).toContainText('1. Get your Form I-20');
  await expect(steps.nth(1)).toContainText('2. Pay the I-901 SEVIS fee');
  await expect(steps.nth(2)).toContainText('3. Fill in the DS-160 form');
  await expect(steps.nth(3)).toContainText('4. Pay the visa fee');
  await expect(steps.nth(4)).toContainText('5. Book your interview');
  await expect(steps.nth(5)).toContainText('6. Gather your documents');
  await expect(steps.nth(6)).toContainText('7. Go to your interview');
  await expect(page.getByText('0 of 7 ticked.')).toBeVisible();

  await page.getByRole('checkbox', { name: '1. Get your Form I-20' }).check();
  await page.getByRole('checkbox', { name: '2. Pay the I-901 SEVIS fee' }).check();
  await expect(page.getByText('2 of 7 ticked.')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('checkbox', { name: '1. Get your Form I-20' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: '2. Pay the I-901 SEVIS fee' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: '3. Fill in the DS-160 form' })).not.toBeChecked();
  await page.getByRole('checkbox', { name: '1. Get your Form I-20' }).uncheck();
  await expect(page.getByText('1 of 7 ticked.')).toBeVisible();

  // Every outside link on the screen is one of the three addresses that were checked.
  const hrefs = await page.locator('main a[href^="http"]').evaluateAll((links) => links.map((a) => a.getAttribute('href')));
  expect(hrefs.length).toBeGreaterThanOrEqual(3);
  for (const href of hrefs) expect(CHECKED).toContain(href);
  expect(new Set(hrefs)).toEqual(new Set(CHECKED));
  // The sites that refused the check are named in plain text, not linked.
  await expect(steps.nth(2)).toContainText('Official site: ceac.state.gov. Link not checked yet: open ceac.state.gov yourself.');
  await expect(steps.nth(4)).toContainText('Official site: travel.state.gov. Link not checked yet: open travel.state.gov yourself.');
  await expect(steps.nth(4)).toContainText('I never log in to it, refresh it or book on it, and I will never ask for that password.');
});

test('dates are shown in the student\'s own time, and a time that does not exist is refused', async ({ page }) => {
  await page.goto('/visa');
  await expect(page.getByText('No dates yet.')).toBeVisible();

  // Program start: 9 AM in New York on Monday 23 August 2027 is 6:30 PM in Mumbai.
  await page.getByLabel('What is it for').selectOption('program_start');
  await page.getByLabel('Date', { exact: true }).fill('2027-08-23');
  await page.getByLabel('Time, if any').fill('09:00');
  await page.getByLabel('Where it happens').selectOption('their');
  await page.getByLabel('Note, if you want one').fill('Orientation');
  await page.getByRole('button', { name: 'Save this date' }).click();
  const start = page.locator('[data-date="Program start"]');
  await expect(start).toContainText('Monday, August 23, 2027, 6:30 PM Mumbai time');
  await expect(start).toContainText('Monday, August 23, 2027, 9:00 AM in New York');
  await expect(start).toContainText('Orientation');
  await expect(start).toContainText('in 39 days');

  // An interview in Mumbai time needs no second line.
  await page.getByLabel('What is it for').selectOption('interview');
  await page.getByLabel('Date', { exact: true }).fill('2027-08-02');
  await page.getByLabel('Time, if any').fill('10:30');
  await page.getByLabel('Where it happens').selectOption('home');
  await page.getByRole('button', { name: 'Save this date' }).click();
  const interview = page.locator('[data-date="Visa interview"]');
  await expect(interview).toContainText('Monday, August 2, 2027, 10:30 AM Mumbai time');
  await expect(interview).not.toContainText('New York');

  // A document expiry is a day with no time.
  await page.getByLabel('What is it for').selectOption('document_expiry');
  await page.getByLabel('Date', { exact: true }).fill('2028-03-06');
  await page.getByRole('button', { name: 'Save this date' }).click();
  await expect(page.locator('[data-date="Document expiry"]')).toContainText('Monday, March 6, 2028');

  // 2:30 AM on 14 March 2027 does not exist in New York: the clocks go forward.
  await page.getByLabel('What is it for').selectOption('interview');
  await page.getByLabel('Date', { exact: true }).fill('2027-03-14');
  await page.getByLabel('Time, if any').fill('02:30');
  await page.getByLabel('Where it happens').selectOption('their');
  await page.getByRole('button', { name: 'Save this date' }).click();
  await expect(page.getByRole('alert').filter({ hasText: '2:30 AM does not exist in New York on that day, because the clocks go forward. Check the time and try again.' })).toBeVisible();
  await expect(page.locator('[data-date]')).toHaveCount(3);

  // A document number in the note is refused.
  await page.getByLabel('Date', { exact: true }).fill('2028-03-06');
  await page.getByLabel('Time, if any').fill('');
  await page.getByLabel('Note, if you want one').fill('Passport number K7302915');
  await page.getByRole('button', { name: 'Save this date' }).click();
  await expect(page.getByRole('alert').filter({ hasText: "Don't put passport, visa or other document numbers in the note. Nothing was saved." })).toBeVisible();
  await expect(page.locator('[data-date]')).toHaveCount(3);

  // They come back in date order, and one can be removed.
  await page.reload();
  await expect(page.locator('[data-date]')).toHaveCount(3);
  expect(await page.locator('[data-date] h3').allTextContents()).toEqual(['Visa interview', 'Program start', 'Document expiry']);
  await page.getByRole('button', { name: /^Remove Document expiry/ }).click();
  await expect(page.locator('[data-date]')).toHaveCount(2);
});
