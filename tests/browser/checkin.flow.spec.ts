// The check-in logic in the browser: what each setting really does, turning suggestions down
// and back on, and the cost line the owner can see.
import { expect, test, type APIRequestContext } from '@playwright/test';
import { advanceTo, resetExample } from './helpers';

// The example night starts on Thursday 15 July 2027, 9:00 PM in Mumbai. Overnight the bank answers
// and says she needs a US phone number first. The transcript deadline passes on Friday at 5 PM New York.
const SAT_MORNING = '2027-07-17T01:30:00Z'; // Saturday 7:00 AM in Mumbai
const SAT_EVENING = '2027-07-17T15:30:00Z'; // Saturday 9:00 PM
const SUN_MORNING = '2027-07-18T01:30:00Z'; // Sunday 7:00 AM

test.beforeEach(async ({ request }: { request: APIRequestContext }) => {
  await resetExample(request);
});

test('Suggest: "Look it over" opens a plan drafted ahead, and nothing was sent or approved', async ({ page, request }) => {
  await advanceTo(request, SAT_EVENING);
  await page.goto('/check-in');
  await expect(page.getByRole('button', { name: 'Suggest' })).toHaveAttribute('aria-pressed', 'true');
  const card = page.locator('[data-suggestion="dependency:us-phone"]');
  await expect(card).toContainText('Get your US phone number');
  await expect(card).toContainText('Your bank visit depends on it, and carriers can take days to reply.');
  await expect(card).toContainText('Ready to go: the plan and the first email are drafted. Nothing sent yet.');

  await card.getByRole('link', { name: 'Look it over' }).click();
  await expect(page).toHaveURL(/\/jobs\/[^/]+\/plan$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText("Here's my plan");
  // It is still only a plan: the limits have not been set, so nothing can go out.
  await expect(page.getByRole('link', { name: 'Set my limits' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Change it' })).toBeVisible();

  await page.goto('/tonight');
  const drafted = page.locator('a[data-job]').filter({ hasText: 'Needs your OK' });
  await expect(drafted).toHaveCount(1);
  await expect(drafted).toContainText('The plan is ready. Nothing is sent until you approve the limits.');

  // "Not tonight" takes the draft away again.
  await page.goto('/check-in');
  await page.getByRole('button', { name: 'Not tonight' }).click();
  await expect(page).toHaveURL(/\/tonight$/);
  await expect(page.locator('a[data-job]').filter({ hasText: 'Needs your OK' })).toHaveCount(0);
});

test('Wait for me: it looks at nothing and prepares nothing', async ({ page, request }) => {
  await page.goto('/check-in');
  await page.getByRole('button', { name: 'Wait for me' }).click();
  await expect(page.getByText('You asked me to wait for you, so I have not looked ahead.')).toBeVisible();

  await advanceTo(request, SAT_EVENING);
  await page.goto('/check-in');
  await expect(page.getByRole('button', { name: 'Wait for me' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('You asked me to wait for you, so I have not looked ahead.')).toBeVisible();
  await expect(page.locator('[data-suggestion]')).toHaveCount(0);
  await expect(page.locator('[data-can-wait]')).toHaveCount(0);
  await page.goto('/tonight');
  await expect(page.locator('a[data-job]').filter({ hasText: 'Needs your OK' })).toHaveCount(0);

  // Switching back to Suggest brings the suggestion back straight away, as a written handoff.
  await page.goto('/check-in');
  await page.getByRole('button', { name: 'Suggest' }).click();
  await expect(page.locator('[data-suggestion="dependency:us-phone"]')).toContainText('Ready to go: I wrote the handoff for you. Nothing sent yet.');
});

test('turning the same kind of suggestion down twice stops it, and it can be turned back on', async ({ page, request }) => {
  // Saturday morning: the morning report suggests the phone number.
  await advanceTo(request, SAT_MORNING);
  await page.goto('/morning');
  await expect(page.getByText('Get your US phone number. The bank needs one to finish your account.')).toBeVisible();
  await page.getByRole('button', { name: 'Not now' }).click();
  await expect(page.getByText('Get your US phone number. The bank needs one to finish your account.')).toHaveCount(0);

  // Once is not enough to stop it: nothing is listed as stopped, and it is back the next morning.
  await page.goto('/check-in');
  await expect(page.getByRole('heading', { name: "What I've stopped suggesting" })).toHaveCount(0);
  await advanceTo(request, SUN_MORNING);
  await page.goto('/morning');
  await expect(page.getByText('Get your US phone number. The bank needs one to finish your account.')).toBeVisible();
  await page.getByRole('button', { name: 'Not now' }).click();
  await expect(page.getByText('Get your US phone number. The bank needs one to finish your account.')).toHaveCount(0);

  // Twice stops that kind. The check-in says so and offers to turn it back on.
  await page.goto('/check-in');
  await expect(page.locator('[data-suggestion="dependency:us-phone"]')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: "What I've stopped suggesting" })).toBeVisible();
  const stopped = page.locator('[data-stopped="dependency:us-phone"]');
  await expect(stopped).toContainText('Things another job is waiting on: a US phone number');
  await stopped.getByRole('button', { name: /Turn back on/ }).click();
  await expect(page.getByRole('heading', { name: "What I've stopped suggesting" })).toHaveCount(0);
  await expect(page.locator('[data-suggestion="dependency:us-phone"]')).toContainText('Get your US phone number');
});

test('the owner can see what looking ahead cost today, and the 40-situation results', async ({ page }) => {
  await page.goto('/results/proactive');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Test results: looking ahead');
  await expect(page.getByTestId('cost-line')).toHaveText('$0.00 today: no model was called. The stand-in ranks suggestions.');
  await expect(page.getByText('The AI itself has not been tested yet.')).toBeVisible();
  await expect(page.getByText('Raised the right item first')).toBeVisible();
  await expect(page.getByText('Spoke up when it should have stayed quiet')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Where the first item was not the one expected' })).toBeVisible();
});
