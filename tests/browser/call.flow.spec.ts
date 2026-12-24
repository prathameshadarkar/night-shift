// When email isn't possible: a utilities job has a call the student makes herself.
// The screen gives the best time for both time zones, a script, what to have ready,
// and a place to save the answer, which ticks the step in the plan.
import { expect, test } from '@playwright/test';
import { advanceTo, MOMENTS, resetExample } from './helpers';

const GOAL = "Find out what's included in our rent and what we have to set up before August 15.";

test('a utilities job: the call plan, the saved answer and the ticked plan step', async ({ page, request }) => {
  await resetExample(request); // Thursday 9:00 PM in Mumbai, 11:30 AM in New York

  // Hand it off.
  await page.goto('/handoff?playbook=utilities');
  await expect(page.getByRole('button', { name: 'Utilities' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByLabel('Say it or type it').fill(GOAL);
  await page.getByRole('button', { name: 'Make a plan' }).click();
  await expect(page).toHaveURL(/\/jobs\/[^/]+\/plan$/);
  await expect(page.getByText('The electricity company only takes calls for new accounts, so that part is a call you make, with a script from me.')).toBeVisible();
  await expect(page.getByText("Ask the landlord's office what is included in the rent")).toBeVisible();
  await expect(page.getByText('You call the electricity company, with my script and the best time')).toBeVisible();
  await page.getByRole('link', { name: 'Set my limits' }).click();
  await expect(page.getByText('Hello, I am one of the new tenants. Which utilities are included in the rent, and which do we need to set up ourselves before we move in? Thank you, Asha')).toBeVisible();
  await page.getByRole('button', { name: 'Approve and go to sleep' }).click();
  await expect(page).toHaveURL(/\/tonight$/);

  // The job screen says which part can't be done by email, and links to the call plan.
  await page.locator('[data-job="Utilities"]').click();
  const note = page.getByTestId('call-note');
  await expect(note).toContainText('The electricity company only opens new accounts by phone.');
  await note.getByRole('link', { name: 'See the call plan' }).click();
  await expect(page).toHaveURL(/\/jobs\/[^/]+\/call$/);

  // The call plan.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Call them yourself');
  await expect(page.getByText("I can't do this part by email, so here is everything you need for the call.")).toBeVisible();
  const best = page.getByTestId('best-time');
  await expect(best).toContainText('Now, until 10:30 PM your time');
  await expect(best).toContainText('That is Thursday 11:45 AM for them.');
  await expect(page.getByText('Their phone line: Monday to Friday, 8 AM to 6 PM, New York time (sample hours).')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What to say' })).toBeVisible();
  await expect(page.locator('ol > li')).toHaveCount(5);
  await expect(page.getByText('I am an international student and I do not have a Social Security number yet. Which ID do you accept instead?')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Have ready' })).toBeVisible();
  await expect(page.getByText('The full address of the apartment, with the unit number')).toBeVisible();

  // An account number is refused and nothing is saved.
  const box = page.getByLabel('What did the electricity company say?');
  await box.fill('They set it up. My account number is 12345678.');
  await page.getByRole('button', { name: 'Save their answer' }).click();
  await expect(page.locator('p[role="alert"]')).toContainText('I never store card, bank or ID numbers');
  await expect(page.getByTestId('saved-answer')).toHaveCount(0);

  // A real answer is saved and the step is ticked.
  await box.fill('They accept a passport and I-20 instead of a Social Security number. The deposit is $150 and it takes three working days.');
  await page.getByRole('button', { name: 'Save their answer' }).click();
  await expect(page.getByTestId('saved-answer')).toHaveCount(1);
  await expect(page.getByTestId('saved-answer')).toContainText('They accept a passport and I-20 instead of a Social Security number.');
  await expect(page.getByText('Saved. I ticked this step in the plan.')).toBeVisible();
  await expect(page.getByLabel('Anything else the electricity company said?')).toHaveValue('');

  // The plan shows the step as done, in a new version with the reason.
  await page.getByRole('link', { name: 'See the plan' }).click();
  await expect(page).toHaveURL(/\/plan$/);
  await expect(page.getByText('When you are up · done')).toBeVisible();
  await expect(page.getByText('Version 2. You called them and saved what they said.')).toBeVisible();

  // Next morning their line is closed, so the best time moves to when it opens.
  await advanceTo(request, MOMENTS.morning);
  await page.goBack();
  await page.reload();
  await expect(page.getByTestId('best-time')).toContainText('Friday at 5:30 PM your time');
  await expect(page.getByTestId('best-time')).toContainText('That is Friday 8 AM for them. The window stays open until 10:30 PM your time.');
  await expect(page.getByTestId('saved-answer')).toHaveCount(1);
});

test('a job that can be done by email has no call plan', async ({ page, request }) => {
  await resetExample(request);
  await advanceTo(request, MOMENTS.morning);
  await page.goto('/tonight');
  await page.locator('[data-job="Bank"]').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Harbor Street Bank');
  await expect(page.getByTestId('call-note')).toHaveCount(0);
  const url = page.url();
  const response = await page.goto(`${url}/call`);
  expect(response?.status()).toBe(404);
});
