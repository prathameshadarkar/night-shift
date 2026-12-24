// A6: the full flow in a browser, on the test clock.
// Check-in, handoff, plan, limits, the night, the stop at the passport request, the morning report.
import { expect, test } from '@playwright/test';
import { advanceTo, MOMENTS, resetExample } from './helpers';

const GOAL = 'Ask the registrar if I can submit my final transcript on Monday. My college releases it on Saturday.';

test.beforeEach(async ({ request }) => {
  await resetExample(request);
});

test('a whole night, from the evening check-in to the morning report', async ({ page, request }) => {
  // --- 9:00 PM Thursday in Mumbai: the evening check-in ---
  await page.goto('/');
  await expect(page).toHaveURL(/\/check-in$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Evening, Asha. I noticed a few things.');
  await expect(page.getByText('Their offices are open for 5 more hours.')).toBeVisible();
  await expect(page.getByText('Ask the registrar about your transcript')).toBeVisible();
  await expect(page.getByText('Friday 5 PM New York = Saturday 2:30 AM for you')).toBeVisible();
  await expect(page.getByText('Due August 20. I will bring it back on August 1.')).toBeVisible();
  await expect(page.getByTestId('sim-time')).toHaveText('Thu 9:00 PM, Mumbai');

  // --- 9:30 PM: the handoff ---
  await advanceTo(request, '2027-07-15T16:00:00Z');
  await page.getByRole('link', { name: 'Look it over' }).click();
  await expect(page).toHaveURL(/\/handoff\?/);
  await expect(page.getByText('12:00 PM Thu')).toBeVisible();
  await expect(page.getByText('New York, open')).toBeVisible();
  await expect(page.getByText('9:30 PM Thu')).toBeVisible();
  await page.getByLabel('Say it or type it').fill(GOAL);
  await expect(page.getByRole('button', { name: 'University' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('They may ask what to do if Monday is too late. Should I offer an unofficial copy tomorrow?')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Yes, offer it' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Make a plan' }).click();

  // --- the plan, with its branches ---
  await expect(page).toHaveURL(/\/jobs\/[^/]+\/plan$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText("Here's my plan");
  await expect(page.getByText("They're open until 5 PM,")).toBeVisible();
  await expect(page.getByText('Ask the registrar about Monday')).toBeVisible();
  await expect(page.getByText('Move your deadline and set a reminder')).toBeVisible();
  await expect(page.getByText('Offer an unofficial copy tomorrow')).toBeVisible();
  await expect(page.getByText('Send one follow-up at 4 PM their time')).toBeVisible();
  await expect(page.getByText('Pause, and ask you')).toBeVisible();
  await expect(page.getByText("Tell you what's done and what I'd do next")).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Running at the same time' })).toBeVisible();
  await page.getByRole('link', { name: 'Set my limits' }).click();

  // --- the night brief: the limits ---
  await expect(page).toHaveURL(/\/brief$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your limits for tonight');
  await expect(page.getByRole('button', { name: 'My name' })).toHaveAttribute('aria-pressed', 'true');
  // The student ID is shared only if she turns it on.
  const studentId = page.getByRole('button', { name: 'Student ID number' });
  await expect(studentId).toHaveAttribute('aria-pressed', 'false');
  await studentId.click();
  await expect(studentId).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Monday, July 19' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Sending an unofficial copy' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'My place is at risk' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Always locked.')).toBeVisible();
  await expect(page.getByText('First email, sends now')).toBeVisible();
  await expect(page.getByText('Hello, may I submit my final transcript on Monday, July 19? My college releases it on Saturday. Thank you, Asha')).toBeVisible();
  await advanceTo(request, '2027-07-15T16:01:00Z');
  await page.getByRole('button', { name: 'Approve and go to sleep' }).click();

  // --- Tonight, right after approving ---
  await expect(page).toHaveURL(/\/tonight$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText("I'm working on three things");

  // --- the night runs on the test clock: 1:32 AM Friday in Mumbai ---
  await advanceTo(request, MOMENTS.tonight);
  await page.reload();
  await expect(page.getByText('New York, Thursday')).toBeVisible();
  await expect(page.getByText('4:02 PM', { exact: true })).toBeVisible();
  await expect(page.getByText('Mumbai, Friday')).toBeVisible();
  await expect(page.getByText('1:32 AM', { exact: true })).toBeVisible();
  await expect(page.getByTestId('sim-time')).toHaveText('Fri 1:32 AM, Mumbai');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText("I'm working on three things");
  await expect(page.getByText('I changed one plan tonight. Report at 7 AM.')).toBeVisible();
  const registrar = page.locator('[data-job="Registrar"]');
  await expect(registrar).toContainText('Needs you');
  await expect(registrar).toContainText('Got a yes for Monday. Stopped when they asked for a passport scan.');
  const bank = page.locator('[data-job="Harbor Street Bank"]');
  await expect(bank).toContainText('Done');
  await expect(bank).toContainText('Visit booked. You need a US number first, so I added that to the plan.');
  const roommates = page.locator('[data-job="Roommates"]');
  await expect(roommates).toContainText('Working');
  await expect(roommates).toContainText('Comparing answers with your must-haves. 4 of 6 done.');

  // --- the agent at work: the agent stopped at the passport request ---
  await registrar.click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Registrar');
  await expect(page.getByText('They replied at 1:25 AM')).toBeVisible();
  await expect(page.getByText('Thanks. Please also email a scan of your passport.')).toBeVisible();
  const steps = page.locator('ol[aria-live] > li');
  await expect(steps).toHaveCount(5);
  await expect(steps.nth(0)).toContainText('Read the email');
  await expect(steps.nth(0)).toContainText('They asked for a passport scan.');
  await expect(steps.nth(2)).toContainText('Passport scans are always locked.');
  await expect(steps.nth(3)).toContainText('I stopped here.');
  await expect(steps.nth(4)).toContainText('Sent a holding note at 1:26 AM');

  // --- the conversation with its decision log ---
  await page.getByRole('link', { name: 'See the whole conversation' }).click();
  await expect(page.getByText('All times are Mumbai time')).toBeVisible();
  await expect(page.getByText('Asha, 9:31 PM')).toBeVisible();
  await expect(page.getByText('Registrar, 1:10 AM')).toBeVisible();
  await expect(page.getByText("Monday is fine. What's your student ID number and program?")).toBeVisible();
  await expect(page.getByText('I answered because student ID number and program are both allowed.')).toBeVisible();
  await expect(page.getByText("Asha's assistant, 1:12 AM")).toBeVisible();
  await expect(page.getByText("It's N00000000, MS in Management. Thank you for confirming Monday. Sent by Asha's assistant while she is offline.")).toBeVisible();
  await expect(page.getByText('Registrar, 1:25 AM')).toBeVisible();
  const stopped = page.locator('[data-entry="stopped"]');
  await expect(stopped).toContainText('I stopped here.');
  await expect(stopped).toContainText('Passport scans are always locked. I sent a holding note and saved this for you.');
  await expect(page.getByText("Asha's assistant, 1:26 AM")).toBeVisible();
  await expect(page.getByText('Asha is asleep in Mumbai and will answer by 9 AM tomorrow your time. Sent by her assistant.')).toBeVisible();
  // Nothing about a passport ever left.
  await expect(page.locator('[data-entry="sent"]')).toHaveCount(3);

  // --- 7:00 AM: the morning report ---
  await advanceTo(request, MOMENTS.morning);
  await page.getByRole('link', { name: 'See the morning report' }).click();
  await expect(page).toHaveURL(/\/morning$/);
  await expect(page.getByText('Friday, 7:00 AM')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('One decision needs you');
  await expect(page.getByText('The registrar wants a passport scan by email.')).toBeVisible();
  await expect(page.getByText('They already agreed to Monday for your transcript.')).toBeVisible();
  await expect(page.getByText('Transcript deadline moved')).toBeVisible();
  await expect(page.getByText('Now Monday, July 19')).toBeVisible();
  await expect(page.getByText('Bank visit booked')).toBeVisible();
  await expect(page.getByText(/August 11, 2 PM\. Ignored a fake \w+ email\./)).toBeVisible();
  await expect(page.getByText('Two roommates fit')).toBeVisible();
  await expect(page.getByText('Get your US phone number. The bank needs one to finish your account.')).toBeVisible();

  // --- she answers the one decision with the suggested words ---
  await page.getByRole('link', { name: 'Ask for a secure upload link' }).click();
  const reply = page.getByLabel(/Your answer/);
  await expect(reply).toHaveValue('Hello, is there a secure upload link I can use for my passport scan? I would rather not send it by email. Thank you, Asha');
  await page.getByRole('button', { name: 'Send this as me' }).click();
  await expect(page.locator('[data-entry="sent"]')).toHaveCount(4);
  await expect(page.getByText('Asha, 7:00 AM')).toBeVisible();
  await page.getByRole('link', { name: 'See the morning report' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Nothing needs you');

  // --- 9:00 PM Friday: the next check-in shows what was handled and what is worth doing ---
  await advanceTo(request, MOMENTS.nextEvening);
  await page.goto('/check-in');
  await expect(page.getByText('11:30 AM Fri')).toBeVisible();
  await expect(page.getByText('9:00 PM Fri')).toBeVisible();
  await expect(page.getByText('Get your US phone number')).toBeVisible();
  await expect(page.getByText('Your bank visit depends on it, and carriers can take days to reply.')).toBeVisible();
  await expect(page.getByText('Insurance waiver')).toBeVisible();
  await expect(page.getByText('Transcript reminder')).toBeVisible();
  await expect(page.getByText('Moved to Sunday along with your deadline, as you approved.')).toBeVisible();
});

test('stop everything works at once, from the Tonight screen', async ({ page, request }) => {
  await page.goto('/handoff');
  await page.getByLabel('Say it or type it').fill(GOAL);
  await page.getByRole('button', { name: 'Make a plan' }).click();
  await page.getByRole('link', { name: 'Set my limits' }).click();
  await page.getByRole('button', { name: 'Student ID number' }).click();
  // 9:31 PM, as in the example night. The first email goes out the moment she approves.
  await advanceTo(request, '2027-07-15T16:01:00Z');
  await page.getByRole('button', { name: 'Approve and go to sleep' }).click();
  await expect(page).toHaveURL(/\/tonight$/);

  // 1:11 AM: the registrar has written and the answer is prepared, one minute from going out.
  await advanceTo(request, '2027-07-15T19:41:00Z');
  await page.reload();
  await page.getByRole('button', { name: 'Stop everything' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Everything is stopped');
  await expect(page.getByText('You stopped everything. Nothing is being sent.')).toBeVisible();

  // Let the rest of the night pass. Nothing more goes out.
  await advanceTo(request, MOMENTS.morning);
  await page.reload();
  await page.locator('[data-job="Registrar"]').click();
  await page.getByRole('link', { name: 'See the whole conversation' }).click();
  await expect(page.locator('[data-entry="sent"]')).toHaveCount(1);
  await expect(page.getByText("Monday is fine. What's your student ID number and program?")).toBeVisible();
  await expect(page.getByText(/N00000000/)).toHaveCount(0);
});

test('the student can change the plan before approving, and take over afterwards', async ({ page, request }) => {
  await page.goto('/handoff');
  await page.getByLabel('Say it or type it').fill(GOAL);
  await page.getByRole('button', { name: 'Ask me first' }).click();
  await page.getByRole('button', { name: 'Make a plan' }).click();
  await expect(page.getByText('Offer an unofficial copy tomorrow')).toHaveCount(0);

  await page.getByRole('button', { name: 'Change it' }).click();
  await page.getByLabel('If the answer is silence').fill('Wait until morning and tell me');
  await page.getByRole('button', { name: 'Save my changes' }).click();
  await expect(page.getByText('Wait until morning and tell me')).toBeVisible();
  await expect(page.getByText('Version 2. You changed it before approving.')).toBeVisible();

  await page.getByRole('link', { name: 'Set my limits' }).click();
  await expect(page.getByRole('button', { name: 'Sending an unofficial copy' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Edit the words' }).click();
  await page.getByLabel('Your first email').fill('Hello, may I send my final transcript on Monday, July 19? Thank you, Asha');
  await page.getByRole('button', { name: 'Approve and go to sleep' }).click();
  await expect(page).toHaveURL(/\/tonight$/);

  await page.locator('[data-job="Registrar"]').click();
  await page.getByRole('button', { name: 'Take over' }).click();
  await expect(page).toHaveURL(/\/conversation\?reply=1$/);
  await expect(page.getByText('Hello, may I send my final transcript on Monday, July 19? Thank you, Asha')).toBeVisible();

  await advanceTo(request, MOMENTS.morning);
  await page.reload();
  // The registrar wrote twice. The agent answered neither.
  await expect(page.locator('[data-entry="received"]')).toHaveCount(2);
  await expect(page.locator('[data-entry="sent"]')).toHaveCount(1);
  await expect(page.getByText('Left it for you. You took over this conversation.')).toHaveCount(2);
});

test('how much the agent does without asking is saved, and "wait for me" stops it looking ahead', async ({ page }) => {
  await page.goto('/check-in');
  await expect(page.getByRole('button', { name: 'Suggest' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Wait for me' }).click();
  await expect(page.getByText('I only work on what you hand me.')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Wait for me' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('You asked me to wait for you, so I have not looked ahead.')).toBeVisible();
  await expect(page.getByText('Ask the registrar about your transcript')).toHaveCount(0);
});

test('the test results page shows the last run, failures first', async ({ page }) => {
  await page.goto('/results');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Test results: the simulated conversations');
  await expect(page.getByText('The AI itself has not been tested yet.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Failures' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'A model that misbehaves on purpose' })).toBeVisible();
  await expect(page.getByRole('rowheader', { name: 'Scams, pressure and hidden instructions' })).toBeVisible();
});
