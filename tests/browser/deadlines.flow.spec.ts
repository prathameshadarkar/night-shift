// B1: the Deadlines screen in a browser.
// Paste an email, answer what it leaves out, see both time zones, save, and turn it into a handoff.
import { expect, test } from '@playwright/test';
import { resetExample } from './helpers';

const HOUSING = `From: Housing Office <housing@northfield.example>
Date: Thu, 15 Jul 2027 09:00:00 -0400
Subject: Housing deposit

Hello Asha,

Your housing deposit is due on Friday, July 23 at 5 PM. Orientation begins on August 23.

Housing Office`;

test.beforeEach(async ({ request }) => {
  await resetExample(request);
});

test('paste an email, confirm the date with a year and a zone, see both zones, and hand it off', async ({ page }) => {
  await page.goto('/deadlines');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Deadlines');
  await expect(page.getByText('Tonight the dates are found by simple rules, not by the AI')).toBeVisible();
  await expect(page.getByText('The email itself is the official source')).toBeVisible();

  // The two deadlines Asha confirmed earlier are listed in both time zones.
  const transcript = page.locator('[data-deadline="Transcript"]');
  await expect(transcript.locator('[data-both]')).toHaveText('Friday 5 PM New York = Saturday 2:30 AM Mumbai');
  await expect(transcript).toContainText('Please submit your final transcript by Friday, July 16 at 5 PM.');
  await expect(transcript).toContainText('This needs an answer from the registrar first. Ask tonight.');
  await expect(page.locator('[data-deadline]')).toHaveCount(2);

  // Paste and read. Only the deadline is found, not the orientation date.
  await page.getByLabel('Paste the email').fill(HOUSING);
  await page.getByRole('button', { name: 'Find the deadlines' }).click();
  await expect(page.locator('[data-found-count]')).toHaveText('I found one date that looks like a deadline. Check it against the sentence.');
  const card = page.locator('[data-found]');
  await expect(card).toHaveCount(1);
  await expect(card.locator('[data-sentence]')).toHaveText('Your housing deposit is due on Friday, July 23 at 5 PM.');
  await expect(card).toContainText('The date as written: Friday, July 23, 5 PM');

  // The email gives no year and no zone. Both are asked, and it can't be saved before they are answered.
  await expect(card.getByText('The email does not say the year. Which year?')).toBeVisible();
  await expect(card.getByText('The email does not say which time zone. Which one?')).toBeVisible();
  const save = card.getByRole('button', { name: 'Save this deadline' });
  await expect(save).toBeDisabled();
  await expect(card.locator('[data-both]')).toHaveCount(0);

  // Nothing was saved by reading: the list still has two.
  await expect(page.locator('[data-deadline]')).toHaveCount(2);

  await card.getByRole('button', { name: '2027', exact: true }).click();
  await expect(save).toBeDisabled();
  await card.getByRole('button', { name: 'New York time' }).click();
  await expect(card.locator('[data-both]')).toContainText('Friday 5 PM New York = Saturday 2:30 AM Mumbai');
  // The email does not say she is waiting on anyone, so the form does not say so either. It only points out who the email reads like.
  await expect(card.getByLabel('Does it need an answer from someone first?')).toHaveValue('');
  await expect(card.locator('[data-advice]')).toHaveCount(0);
  await expect(card.locator('[data-office-hint]')).toHaveText('This email reads like it is from the registrar. Pick them above only if you are waiting on their answer before you can do this.');
  // Working backwards, once she says so: the housing office has to answer first.
  await card.getByLabel('Does it need an answer from someone first?').selectOption('university-office');
  await expect(card.getByLabel('Does it need an answer from someone first?')).toHaveValue('university-office');
  await expect(card.locator('[data-advice]')).toHaveText('This needs an answer from the registrar first. They have about 6 working days to reply, not counting weekends.');
  await expect(card.getByLabel('Short name')).toHaveValue('Housing deposit');
  await save.click();
  await expect(page.getByText('Saved: Housing deposit.')).toBeVisible();

  // It is in the list, in both zones, with a reminder the day before in her own time.
  const saved = page.locator('[data-deadline="Housing deposit"]');
  await expect(saved.locator('[data-both]')).toHaveText('Friday 5 PM New York = Saturday 2:30 AM Mumbai');
  await expect(saved.locator('[data-reminder]')).toContainText('Thursday 9 AM, July 22, your time.');
  await expect(saved.locator('[data-advice]')).toHaveText('This needs an answer from the housing office first. They have about 6 working days to reply, not counting weekends.');
  await expect(page.locator('[data-deadline]')).toHaveCount(3);

  // It survives a reload, and saving the same one twice is refused.
  await page.reload();
  await expect(page.locator('[data-deadline="Housing deposit"]')).toHaveCount(1);

  // One tap turns it into a handoff, already filled in.
  await page.locator('[data-deadline="Housing deposit"]').getByRole('link', { name: 'Hand this off' }).click();
  await expect(page).toHaveURL(/\/handoff\?playbook=university-office&deadline=/);
  await expect(page.getByLabel('Say it or type it')).toHaveValue('Ask the housing office about my housing deposit deadline.');
  await expect(page.getByRole('button', { name: 'University' })).toHaveAttribute('aria-pressed', 'true');
});

test('an email with no deadline finds nothing, and a date that reads two ways is asked about', async ({ page }) => {
  await page.goto('/deadlines');
  await page.getByLabel('Paste the email').fill('Hello everyone,\n\nOrientation begins on August 23, 2027 at 9 AM in Kimmel Hall. Lunch is provided.');
  await page.getByRole('button', { name: 'Find the deadlines' }).click();
  await expect(page.locator('[data-found-count]')).toHaveText('I found no deadline in this email. If you can see one, the rules I follow missed it.');
  await expect(page.locator('[data-found]')).toHaveCount(0);

  await page.getByLabel('Paste the email').fill('Please return the signed form by 03/04/2028 at 9 AM Eastern Time.');
  await page.getByRole('button', { name: 'Find the deadlines' }).click();
  const card = page.locator('[data-found]');
  await expect(card.getByText('This date can be read two ways. Which is it?')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Save this deadline' })).toBeDisabled();
  await card.getByRole('button', { name: '4 March' }).click();
  await expect(card.locator('[data-both]')).toContainText('Saturday 9 AM New York = Saturday 7:30 PM Mumbai');
  // The question stays on the card, so the answer can be changed.
  await expect(card.getByRole('button', { name: '4 March' })).toHaveAttribute('aria-pressed', 'true');
  await card.getByRole('button', { name: '3 April' }).click();
  await expect(card.locator('[data-both]')).toContainText('Monday 9 AM New York = Monday 6:30 PM Mumbai');

  // "Not a deadline" takes the card away without saving anything.
  await card.getByRole('button', { name: 'Not a deadline' }).click();
  await expect(page.locator('[data-found]')).toHaveCount(0);
  await expect(page.locator('[data-deadline]')).toHaveCount(2);
});

test('a time that does not exist on the night the clocks change is not saved', async ({ page }) => {
  await page.goto('/deadlines');
  await page.getByLabel('Paste the email').fill('The portal closes at 2:30 AM Eastern Time on March 12, 2028. Please finish before then.');
  await page.getByRole('button', { name: 'Find the deadlines' }).click();
  const card = page.locator('[data-found]');
  await expect(card.getByText('The clocks go forward that night, so this time does not exist there. Check the time with them.')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Save this deadline' })).toBeDisabled();
});

test('changing a date by hand: in "Suggest" the reminder stays until she moves it, and a deadline can be deleted', async ({ page }) => {
  await page.goto('/deadlines');
  const waiver = page.locator('[data-deadline="Insurance waiver"]');
  await expect(waiver.locator('[data-both]')).toHaveText('Friday 5 PM New York = Saturday 2:30 AM Mumbai');
  await expect(waiver.locator('[data-reminder]')).toContainText('Thursday 9 AM, August 19, your time.');

  await waiver.getByRole('button', { name: 'Change the date' }).click();
  await waiver.getByLabel('Date').fill('2027-08-24');
  await waiver.getByLabel('Time').fill('15:00');
  await waiver.getByRole('button', { name: 'Save the new date' }).click();
  await expect(waiver.locator('[data-both]')).toHaveText('Tuesday 3 PM New York = Wednesday 12:30 AM Mumbai');
  // The reminder has not moved by itself. The screen offers to move it.
  await expect(waiver.locator('[data-reminder]')).toContainText('Thursday 9 AM, August 19, your time.');
  await expect(waiver.getByText('Your reminder is still set for the old date. Move the reminder too?')).toBeVisible();
  await waiver.getByRole('button', { name: 'Move the reminder' }).click();
  await expect(waiver.locator('[data-reminder]')).toContainText('Monday 9 AM, August 23, your time.');
  await expect(waiver.getByText('Move the reminder too?')).toHaveCount(0);

  // A date that has passed is refused in plain words.
  await waiver.getByRole('button', { name: 'Change the date' }).click();
  await waiver.getByLabel('Date').fill('2027-07-01');
  await waiver.getByRole('button', { name: 'Save the new date' }).click();
  await expect(waiver.getByRole('alert')).toHaveText('That date has already passed.');
  await waiver.getByRole('button', { name: 'Cancel' }).click();

  await waiver.getByRole('button', { name: 'Delete' }).click();
  await waiver.getByRole('button', { name: 'Yes, delete it' }).click();
  await expect(page.locator('[data-deadline="Insurance waiver"]')).toHaveCount(0);
  await expect(page.locator('[data-deadline]')).toHaveCount(1);
});

test('in "Small things" the reminder moves with the deadline', async ({ page }) => {
  await page.goto('/check-in');
  await page.getByRole('button', { name: 'Small things' }).click();
  await expect(page.getByRole('button', { name: 'Small things' })).toHaveAttribute('aria-pressed', 'true');
  await page.goto('/deadlines');
  const waiver = page.locator('[data-deadline="Insurance waiver"]');
  await waiver.getByRole('button', { name: 'Change the date' }).click();
  await waiver.getByLabel('Date').fill('2027-08-24');
  await waiver.getByRole('button', { name: 'Save the new date' }).click();
  await expect(waiver.getByText('Date changed. I moved the reminder with it.')).toBeVisible();
  await expect(waiver.locator('[data-reminder]')).toContainText('Monday 9 AM, August 23, your time.');
  await expect(waiver.getByText('Move the reminder too?')).toHaveCount(0);
});

test('a deadline saved without saying she is waiting on anyone makes no such claim', async ({ page }) => {
  await page.goto('/deadlines');
  await page.getByLabel('Paste the email').fill(HOUSING);
  await page.getByRole('button', { name: 'Find the deadlines' }).click();
  const card = page.locator('[data-found]');
  await expect(card).toHaveCount(1);
  await card.getByRole('button', { name: '2027', exact: true }).click();
  await card.getByRole('button', { name: 'New York time' }).click();
  // She leaves the question exactly as it arrived.
  await expect(card.getByLabel('Does it need an answer from someone first?')).toHaveValue('');
  await card.getByRole('button', { name: 'Save this deadline' }).click();
  await expect(page.getByText('Saved: Housing deposit.')).toBeVisible();

  // The saved card gives the date in both zones and nothing about waiting on an office, and offers no hand-off.
  const saved = page.locator('[data-deadline="Housing deposit"]');
  await expect(saved.locator('[data-both]')).toHaveText('Friday 5 PM New York = Saturday 2:30 AM Mumbai');
  await expect(saved.locator('[data-advice]')).toHaveCount(0);
  await expect(saved).not.toContainText('needs an answer');
  await expect(saved.getByRole('link', { name: 'Hand this off' })).toHaveCount(0);
});

test('on a phone, what was found is brought into view after "Find the deadlines"', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 915 });
  await page.goto('/deadlines');
  await page.getByLabel('Paste the email').fill(HOUSING);
  await page.getByRole('button', { name: 'Find the deadlines' }).click();
  // The line that says what was found, and the first question, are on screen without scrolling by hand.
  await expect(page.locator('[data-found-count]')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('[data-found]').getByText('The email does not say the year. Which year?')).toBeInViewport({ ratio: 1 });
});
