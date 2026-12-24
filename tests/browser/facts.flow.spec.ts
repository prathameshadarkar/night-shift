// My facts and limits: see, add, change and delete every saved fact, refuse locked
// numbers, change the settings, see the limits, delete everything.
import { expect, test } from '@playwright/test';
import { resetExample } from './helpers';

const REFUSAL = "I don't store passport, visa, bank, card or government ID numbers, so I can never share them by mistake. Nothing was saved.";

test.beforeEach(async ({ request }) => {
  await resetExample(request);
});

test('every saved fact can be seen, added, changed and deleted', async ({ page }) => {
  await page.goto('/facts');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('My facts and limits');
  await expect(page.getByText('This is a simulation.')).toBeVisible();
  await expect(page.getByText(/there is no sign-in yet/)).toBeVisible();

  const program = page.locator('[data-fact="program"]');
  await expect(program).toContainText('Program');
  await expect(program).toContainText('MS in Management');
  await expect(program).toContainText('Ordinary');
  const studentId = page.locator('[data-fact="student_id"]');
  await expect(studentId).toContainText('N00000000');
  await expect(studentId).toContainText('Shared only when you switch it on for a job. It starts switched off every time.');
  const before = await page.locator('[data-fact]').count();

  // Add one.
  await page.getByLabel('Name', { exact: true }).fill('Visa appointment date');
  await page.getByLabel('The fact', { exact: true }).fill('Thursday, July 22');
  await page.getByRole('button', { name: 'Save this fact' }).click();
  await expect(page.getByText('Saved "Visa appointment date".')).toBeVisible();
  await expect(page.locator('[data-fact="visa_appointment_date"]')).toContainText('Thursday, July 22');
  await expect(page.locator('[data-fact]')).toHaveCount(before + 1);

  // Change one.
  await page.getByRole('button', { name: 'Change Program' }).click();
  await program.getByLabel('The fact').fill('MS in Finance');
  await program.getByRole('button', { name: 'Save changes' }).click();
  await expect(program).toContainText('MS in Finance');
  await expect(program).not.toContainText('MS in Management');

  // Delete one, after one clear confirmation.
  await page.getByRole('button', { name: 'Delete Phone number' }).click();
  await expect(page.getByText('Delete "Phone number"? It can\'t be undone.')).toBeVisible();
  await page.getByRole('button', { name: 'Keep it' }).click();
  await expect(page.locator('[data-fact="phone"]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Delete Phone number' }).click();
  await page.getByRole('button', { name: 'Yes, delete it' }).click();
  await expect(page.locator('[data-fact="phone"]')).toHaveCount(0);

  // It all holds after loading the page again.
  await page.reload();
  await expect(page.locator('[data-fact="phone"]')).toHaveCount(0);
  await expect(page.locator('[data-fact="program"]')).toContainText('MS in Finance');
  await expect(page.locator('[data-fact="visa_appointment_date"]')).toHaveCount(1);
  await expect(page.locator('[data-fact]')).toHaveCount(before);
});

test('passport, bank, card and government ID numbers, and passwords, are refused and nothing is stored', async ({ page }) => {
  await page.goto('/facts');
  const before = await page.locator('[data-fact]').count();
  const tries: [string, string, string][] = [
    ['Passport number', 'K7302915', REFUSAL],
    ['Travel details', '123-45-6789', REFUSAL],
    ['Payment', '4242 4242 4242 4242', REFUSAL],
    ['Bank account', '004512345678', REFUSAL],
    ['Booking site password', 'hunter2hunter2', "I don't store passwords, PINs or logins of any kind, for any site. Nothing was saved."],
  ];
  for (const [name, value, message] of tries) {
    await page.getByLabel('Name', { exact: true }).fill(name);
    await page.getByLabel('The fact', { exact: true }).fill(value);
    await page.getByRole('button', { name: 'Save this fact' }).click();
    await expect(page.getByRole('alert').filter({ hasText: message })).toBeVisible();
  }
  await page.reload();
  await expect(page.locator('[data-fact]')).toHaveCount(before);
  await expect(page.getByText('K7302915')).toHaveCount(0);
  await expect(page.getByText('4242 4242 4242 4242')).toHaveCount(0);

  // An ordinary fact cannot be turned into one either.
  await page.getByRole('button', { name: 'Change Program' }).click();
  const program = page.locator('[data-fact="program"]');
  await program.getByLabel('The fact').fill('SSN 123-45-6789');
  await program.getByRole('button', { name: 'Save changes' }).click();
  await expect(program.getByRole('alert')).toHaveText(REFUSAL);
  await page.reload();
  await expect(page.locator('[data-fact="program"]')).toContainText('MS in Management');
});

test('the settings are saved and take effect on every screen', async ({ page }) => {
  await page.goto('/facts');
  await expect(page.getByTestId('line-preview')).toHaveText('"Sent by Asha\'s assistant while she is offline."');
  await expect(page.getByText('Saved zone: it is 9:00 PM on Thursday there now.')).toBeVisible();
  await expect(page.getByText('Saved zone: it is 11:30 AM on Thursday there now.')).toBeVisible();

  await page.getByRole('radio', { name: 'they' }).check();
  await expect(page.getByTestId('line-preview')).toHaveText('"Sent by Asha\'s assistant while they are offline."');

  // A time zone that does not exist is refused, and nothing changes.
  await page.getByLabel('Your time zone').fill('Mars/Olympus');
  await page.getByRole('button', { name: 'Save these settings' }).click();
  await expect(page.getByRole('alert').filter({ hasText: '"Mars/Olympus" is not a time zone I know. Use a name like Asia/Kolkata.' })).toBeVisible();
  await expect(page.getByTestId('sim-time')).toHaveText('Thu 9:00 PM, Mumbai');

  // A real one, with a new city and new times.
  await page.getByLabel('Your city').fill('Kathmandu');
  await page.getByLabel('Your time zone').fill('Asia/Kathmandu');
  await page.getByLabel('You wake up at').fill('06:30');
  await page.getByRole('button', { name: 'Save these settings' }).click();
  await expect(page.getByText('Saved. Every screen and every new message uses this from now on.')).toBeVisible();
  // Kathmandu is 15 minutes ahead of Mumbai.
  await expect(page.getByTestId('sim-time')).toHaveText('Thu 9:15 PM, Kathmandu');
  await expect(page.getByText('Saved zone: it is 9:15 PM on Thursday there now.')).toBeVisible();

  await page.reload();
  await expect(page.getByRole('radio', { name: 'they' })).toBeChecked();
  await expect(page.getByLabel('Your time zone')).toHaveValue('Asia/Kathmandu');
  await expect(page.getByLabel('You wake up at')).toHaveValue('06:30');
  await expect(page.getByTestId('line-preview')).toHaveText('"Sent by Asha\'s assistant while they are offline."');

  // Another screen uses the new city and zone too.
  await page.goto('/check-in');
  await expect(page.getByText('9:15 PM Thu')).toBeVisible();
  await expect(page.getByText('Kathmandu').first()).toBeVisible();
});

test('the limits that always apply are spelled out, for every kind of job', async ({ page }) => {
  await page.goto('/facts');
  await expect(page.getByRole('heading', { name: 'Limits that always apply' })).toBeVisible();
  await expect(page.getByText('I never send passport, visa, bank, card or government ID numbers, or scans of them.')).toBeVisible();
  await expect(page.getByText(/I send at most 4 messages in one conversation in one night/)).toBeVisible();
  await expect(page.getByText('I change a plan at most 3 times in one night. After that I stop and ask you.')).toBeVisible();

  const university = page.locator('[data-playbook="university-office"]');
  await university.locator('summary').click();
  await expect(university).toContainText('I always ask you first about');
  await expect(university).toContainText('Anything about fees');
  const bank = page.locator('[data-playbook="bank"]');
  await bank.locator('summary').click();
  await expect(bank).toContainText('Anything about fees, deposits or balances');
  const roommates = page.locator('[data-playbook="roommates"]');
  await roommates.locator('summary').click();
  await expect(roommates).toContainText('religion, caste, race, nationality, disability or sexual orientation');
});

test('delete everything removes it all after one clear confirmation', async ({ page }) => {
  await page.goto('/tonight');
  // The example evening has the bank job and the roommate link running.
  await expect(page.locator('[data-job="Bank"]')).toHaveCount(1);
  await expect(page.locator('[data-job="Roommates"]')).toHaveCount(1);

  await page.goto('/facts');
  await page.getByRole('button', { name: 'Delete everything' }).click();
  await expect(page.getByText("Delete everything? It can't be undone.")).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('[data-fact]').first()).toBeVisible();

  await page.getByRole('button', { name: 'Delete everything' }).click();
  await page.getByRole('button', { name: 'Yes, delete everything' }).click();
  await expect(page.getByText(/^Deleted \d+ jobs, \d+ conversations?, \d+ messages?, \d+ facts(,| and) 2 deadlines/)).toBeVisible();
  await expect(page.locator('[data-fact]')).toHaveCount(0);
  await expect(page.getByText('Nothing is saved. I know nothing about you beyond your first name and time zones.')).toBeVisible();

  await page.goto('/tonight');
  await expect(page.locator('[data-job]')).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Nothing is running tonight');
  // The app still opens, with the student's name and time zones.
  await page.goto('/facts');
  await expect(page.getByLabel('Your first name')).toHaveValue('Asha');
});
