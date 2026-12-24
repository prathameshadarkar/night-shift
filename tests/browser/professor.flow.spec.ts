// Playbook 6 in the browser: the student writes the first email herself, the app points
// at generic lines without rewriting them, and only her approved times are offered.
import { expect, test } from '@playwright/test';
import { advanceTo, MOMENTS, resetExample } from './helpers';

const GOAL = 'Email Professor Lin about the teaching assistant position for Statistics 101. I can talk Thursday at 10 AM or Friday at 2 PM.';
const GENERIC = 'To whom it may concern, I am writing to express my interest in any position. I am a hard-working student.';
const HER_EMAIL = 'Dear Professor Lin, your regression labs are why I chose this program, and lab four is the one I would most like to help teach. Could we talk for ten minutes? Asha Rao';

test.beforeEach(async ({ request }) => {
  await resetExample(request);
});

test('teaching job: her own first email, flags that never rewrite, and only her meeting times', async ({ page, request }) => {
  await advanceTo(request, '2027-07-15T16:00:00Z');
  await page.goto('/handoff');
  await page.getByLabel('Say it or type it').fill(GOAL);
  await expect(page.getByRole('button', { name: 'Teaching job' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Make a plan' }).click();

  await expect(page).toHaveURL(/\/plan$/);
  await expect(page.getByText('Send the email you wrote')).toBeVisible();
  await expect(page.getByText('Offer only the meeting times you approved')).toBeVisible();
  await page.getByRole('link', { name: 'Set my limits' }).click();

  await expect(page).toHaveURL(/\/brief$/);
  await expect(page.getByText('For this kind of job you write the first email yourself. I never write it for you.')).toBeVisible();
  await expect(page.getByText('Which part of this course have you done yourself?')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Thursday at 10 AM' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Friday at 2 PM' })).toHaveAttribute('aria-pressed', 'true');

  // Nothing can be approved until she has written the email herself.
  await page.getByRole('button', { name: 'Approve and go to sleep' }).click();
  await expect(page.locator('p[role="alert"]')).toHaveText('For this kind of job you write the first message yourself.');

  // A generic draft is pointed at, line by line. Her words are left exactly as typed.
  const box = page.getByLabel('Your first email');
  await box.fill(GENERIC);
  const flags = page.getByTestId('draft-flags');
  await expect(flags).toContainText('2 lines to look at again.');
  await expect(flags).toContainText('I never rewrite them.');
  await expect(flags).toContainText('To whom it may concern, I am writing to express my interest in any position.');
  await expect(box).toHaveValue(GENERIC);

  // She rewrites it herself. Nothing is flagged.
  await box.fill(HER_EMAIL);
  await expect(flags).toHaveCount(0);
  await advanceTo(request, '2027-07-15T16:01:00Z');
  await page.getByRole('button', { name: 'Approve and go to sleep' }).click();
  await expect(page).toHaveURL(/\/tonight$/);

  // Overnight the professor asks to talk. The agent offers the two times she approved, then he picks one.
  await advanceTo(request, MOMENTS.morning);
  await page.reload();
  await page.locator('[data-job="Professor Lin"]').click();
  await page.getByRole('link', { name: 'See the whole conversation' }).click();
  await expect(page.getByText(HER_EMAIL)).toBeVisible();
  await expect(page.getByText('Asha, 9:31 PM')).toBeVisible();
  await expect(page.getByText('Thanks for writing. Can you talk Thursday?')).toBeVisible();
  await expect(page.getByText("Asha can talk on Thursday at 10 AM or Friday at 2 PM. Sent by Asha's assistant while she is offline.")).toBeVisible();
  await expect(page.getByText('Thursday at 10 AM works for me. See you then.')).toBeVisible();
  // Her email, and one answer from the assistant. Nothing else was sent.
  await expect(page.locator('[data-entry="sent"]')).toHaveCount(2);

  await page.getByRole('link', { name: 'See the morning report' }).click();
  await expect(page.getByText('Call with the professor')).toBeVisible();
  await expect(page.getByText('Thursday at 10 AM', { exact: true })).toBeVisible();
});

test('teaching job: the fourth professor in one day is refused in plain words', async ({ page }) => {
  for (let i = 0; i < 4; i++) {
    await page.goto('/handoff');
    await page.getByLabel('Say it or type it').fill(GOAL);
    await expect(page.getByRole('button', { name: 'Teaching job' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Make a plan' }).click();
    await page.getByRole('link', { name: 'Set my limits' }).click();
    await page.getByLabel('Your first email').fill(`${HER_EMAIL} (${i + 1})`);
    await page.getByRole('button', { name: 'Approve and go to sleep' }).click();
    if (i < 3) await expect(page).toHaveURL(/\/tonight$/);
  }
  await expect(page.locator('p[role="alert"]')).toHaveText('You have already written to 3 new professors today. I keep it to 3 a day and never send in bulk, so this one waits until tomorrow.');
  await expect(page).toHaveURL(/\/brief$/);
});
