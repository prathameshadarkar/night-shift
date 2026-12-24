// The phone screen: three sample routes compared, the costly detail pointed out, and the
// missing US number caught once another job says she needs one.
import { expect, test } from '@playwright/test';
import { advanceTo, MOMENTS, resetExample } from './helpers';

test.beforeEach(async ({ request }) => {
  await resetExample(request);
});

test('three sample routes, with costs that follow the length of stay', async ({ page }) => {
  await page.goto('/phone');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Three ways to stay connected');
  await expect(page.getByText('Sample plans with invented names and prices.')).toBeVisible();
  const plans = page.locator('[data-plan]');
  await expect(plans).toHaveCount(3);
  for (const id of ['roaming', 'travel-esim', 'us-prepaid']) await expect(page.locator(`[data-plan="${id}"]`)).toContainText('(sample)');
  // It compares. It never names a best plan or recommends one, and it says so.
  await expect(page.getByText('never pick a “best” plan')).toBeVisible();
  await expect(page.getByText(/recommend|best plan|best choice|our pick/i)).toHaveCount(0);

  // Ten months by default: the eSIM is the lowest cost, the prepaid plan's price goes up after three months.
  await expect(page.locator('[data-plan="travel-esim"]')).toContainText('$110');
  await expect(page.locator('[data-plan="roaming"]')).toContainText('$320');
  const prepaid = page.locator('[data-plan="us-prepaid"]');
  await expect(prepaid).toContainText('$400');
  await expect(prepaid).toContainText('$25 a month for 3 months, then $45, plus $10 to start');
  await expect(prepaid).toContainText('The price goes from $25 to $45 a month after 3 months.');
  await expect(prepaid).toContainText('Not confirmed');

  // Three months: no price rise inside the stay.
  await page.getByLabel('How many months will you use it?').fill('3');
  await page.getByRole('button', { name: 'Update' }).click();
  await expect(page).toHaveURL(/\/phone\?months=3$/);
  await expect(prepaid).toContainText('$85');
  await expect(prepaid).not.toContainText('The price goes from');
  await expect(page.getByText('Costs below are for 3 months.')).toBeVisible();

  // Nonsense in the address falls back to a school year.
  await page.goto('/phone?months=999');
  await expect(page.getByText('Costs below are for 10 months.')).toBeVisible();
});

test('catches that the lowest-cost route has no US number, once the bank says she needs one', async ({ page, request }) => {
  await page.goto('/phone');
  const need = page.getByTestId('us-number-need');
  await expect(need).toContainText('Nothing you have handed me needs a US number yet.');
  await expect(page.getByText('No US number, and you need one.')).toHaveCount(0);

  // Overnight the bank's branch writes that she will need a US phone number.
  await advanceTo(request, MOMENTS.morning);
  await page.reload();
  await expect(need).toContainText('You need a US number.');
  await expect(need).toContainText('Harbor Street Bank said you need a US phone number.');
  await expect(need).toContainText('The lowest-cost route, a travel eSIM, has no US number. The lowest-cost route with a US number is a US prepaid plan: $400 over 10 months.');
  await expect(page.locator('[data-plan="travel-esim"]')).toContainText('No US number, and you need one.');
  await expect(page.locator('[data-plan="roaming"]')).toContainText('No US number, and you need one.');
  await expect(page.locator('[data-plan="us-prepaid"]')).not.toContainText('No US number');
});

test('"Ask this carrier tonight" starts a phone handoff, and the plan never offers to buy anything', async ({ page }) => {
  await page.goto('/phone');
  // Only the carrier the simulation can write to has the button, and only while the fact is unconfirmed.
  await expect(page.getByRole('link', { name: 'Ask this carrier tonight' })).toHaveCount(1);
  await page.locator('[data-plan="us-prepaid"]').getByRole('link', { name: 'Ask this carrier tonight' }).click();
  await expect(page).toHaveURL(/\/handoff\?playbook=phone&goal=/);
  await expect(page.getByLabel('Say it or type it')).toHaveValue('Ask Brightline Mobile if I can activate before I fly and pay with a card from my home bank.');
  await expect(page.getByRole('button', { name: 'Phone' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('They may not take a card from your home bank. If they say no, should I ask whether there is another way to pay? I only ask. I never pay.')).toBeVisible();
  await page.getByRole('button', { name: 'Make a plan' }).click();

  await expect(page).toHaveURL(/\/jobs\/[^/]+\/plan$/);
  await expect(page.getByText('Ask the carrier your questions')).toBeVisible();
  await expect(page.getByText('Ask if there is another way to pay')).toBeVisible();
  await expect(page.getByText('Where I found their address and hours: Brightline Mobile, help for international students (sample)')).toBeVisible();
  await page.getByRole('link', { name: 'Set my limits' }).click();

  await expect(page.getByRole('button', { name: 'Another way to pay' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'I could lose a phone number' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Hello, may I activate before I fly and pay with a card from my home bank? Thank you, Asha')).toBeVisible();
  await page.getByRole('button', { name: 'Approve and go to sleep' }).click();
  await expect(page).toHaveURL(/\/tonight$/);
  await expect(page.locator('[data-job="Phone"]')).toContainText('Working');
});
