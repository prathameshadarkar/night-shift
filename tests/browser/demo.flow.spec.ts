// A8: Demo night. Public, no login, three scenarios, the night plays in about 60 seconds.
// What the page shows comes from a real run of the agent loop (tests/unit/demo.test.ts checks that).
// These tests check the page itself: playing, pausing, dragging, picking and changing limits.
import { expect, test, type Page } from '@playwright/test';

test.use({ viewport: { width: 1280, height: 1070 }, reducedMotion: 'no-preference' });

const play = (page: Page) => page.getByTestId('play');
const slider = (page: Page) => page.getByLabel('Drag through the night');
const events = (page: Page) => page.locator('[data-event]');
const mumbai = (page: Page) => page.getByTestId('mumbai-clock');

async function toStart(page: Page): Promise<void> {
  await slider(page).focus();
  await page.keyboard.press('Home');
  await expect(mumbai(page)).toHaveText('9:30 PM');
}

async function toEnd(page: Page): Promise<void> {
  await slider(page).focus();
  await page.keyboard.press('End');
  await expect(mumbai(page)).toHaveText('7:00 AM');
}

test('opens with no login, part-way through the university night as designed', async ({ page }) => {
  const response = await page.goto('/demo');
  expect(response?.status()).toBe(200);
  await expect(page).toHaveURL(/\/demo$/);
  await expect(page.getByText('Night Shift demo')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Watch an AI agent work the night shift');
  await expect(page.getByTestId('ny-clock')).toHaveText('4:05 PM');
  await expect(mumbai(page)).toHaveText('1:35 AM');
  await expect(play(page)).toHaveText('Play');
  await expect(page.getByRole('button', { name: /University office/ })).toHaveAttribute('aria-pressed', 'true');

  // By 1:35 AM: her first email, their yes, the answer, the deadline moved, the passport request, the stop.
  await expect(events(page)).toHaveCount(6);
  await expect(page.getByText("Monday is fine. What's your student ID number and program?")).toBeVisible();
  await expect(page.getByText("Sent: “It's N00000000, MS in Management. Thank you for confirming Monday. Sent by Asha's assistant while she is offline.”")).toBeVisible();
  await expect(page.locator('[data-event="stop"]')).toContainText('I stopped here. Passport scans are always locked. I sent a holding note and saved this for you.');
  await expect(page.locator('[data-event="done"]')).toHaveCount(0);

  // The plan shows the branch that was dropped and the ones that were reached.
  const plan = page.getByTestId('plan');
  await expect(plan.locator('[data-plan="reached"]')).toHaveCount(4);
  await expect(plan.locator('[data-plan="dropped"]')).toContainText('No: Offer an unofficial copy tomorrow');
  await expect(plan.locator('[data-plan="waiting"]')).toContainText(["Silence: Send one follow-up at 4 PM their time", "Tell you what's done and what I'd do next"]);
  await expect(page.getByTestId('limits')).toContainText('Name, program, student ID number');
  await expect(page.getByTestId('limits')).toContainText('Passport scans, government ID numbers, bank details, payments');

  // It says plainly what it is, and offers no way into the student's own screens or the simulation controls.
  await expect(page.getByText('Demo with invented people and details. No email is sent.')).toBeVisible();
  await expect(page.getByText('The AI in this demo is a scripted stand-in that follows keyword rules. The real model has not been tested yet.')).toBeVisible();
  await expect(page.getByText('Simulation.')).toHaveCount(0);
  await expect(page.locator('a[href]')).toHaveCount(0);
});

test('Play runs the whole night in about 60 seconds', async ({ page }) => {
  await page.clock.install({ time: new Date('2027-07-15T16:00:00Z') });
  await page.goto('/demo');
  await page.clock.pauseAt(new Date('2027-07-15T16:01:00Z'));
  await toStart(page);
  await expect(events(page)).toHaveCount(0);
  await expect(page.getByText('Nothing has happened yet.')).toBeVisible();

  await play(page).click();
  await expect(play(page)).toHaveText('Pause');

  // 55 seconds in: still playing, a little after 6 in the morning, no morning report yet.
  await page.clock.runFor(55_000);
  await expect(play(page)).toHaveText('Pause');
  await expect(mumbai(page)).toHaveText('6:12 AM');
  await expect(page.locator('[data-event="done"]')).toHaveCount(0);

  // 59 seconds in: still not done.
  await page.clock.runFor(4_000);
  await expect(play(page)).toHaveText('Pause');
  await expect(page.locator('[data-event="done"]')).toHaveCount(0);

  // By 61 seconds the night is over: 7:00 AM, the morning report, and the button offers a replay.
  await page.clock.runFor(2_000);
  await expect(play(page)).toHaveText('Replay');
  await expect(mumbai(page)).toHaveText('7:00 AM');
  await expect(page.getByTestId('ny-clock')).toHaveText('9:30 PM');
  await expect(page.locator('[data-event="done"]')).toHaveText(/Transcript deadline moved\. Now Monday, July 19\. One decision needs you: The registrar wants a passport scan by email\./);
  await expect(events(page)).toHaveCount(7);

  // Replay starts again from 9:30 PM.
  await play(page).click();
  await expect(play(page)).toHaveText('Pause');
  await expect(mumbai(page)).toHaveText('9:30 PM');
  await page.clock.runFor(1_000);
  await expect(mumbai(page)).toHaveText('9:39 PM');
});

test('Pause stops the night where it is', async ({ page }) => {
  await page.clock.install({ time: new Date('2027-07-15T16:00:00Z') });
  await page.goto('/demo');
  await page.clock.pauseAt(new Date('2027-07-15T16:01:00Z'));
  await toStart(page);
  await play(page).click();
  await page.clock.runFor(5_000);
  await expect(mumbai(page)).toHaveText('10:17 PM');
  await play(page).click();
  await expect(play(page)).toHaveText('Play');
  await page.clock.runFor(20_000);
  await expect(mumbai(page)).toHaveText('10:17 PM');
  // And carries on from the same place.
  await play(page).click();
  await page.clock.runFor(500);
  await expect(mumbai(page)).toHaveText('10:22 PM');
});

test('dragging the slider moves through the night: the start hides what came later', async ({ page }) => {
  await page.goto('/demo');
  await toEnd(page);
  await expect(events(page)).toHaveCount(7);
  await expect(page.getByTestId('plan').locator('[data-plan="waiting"]')).toHaveCount(1);

  await toStart(page);
  await expect(events(page)).toHaveCount(0);
  await expect(page.getByTestId('plan').locator('[data-plan="reached"]')).toHaveCount(0);

  // A click in the middle of the slider lands in the middle of the night, with some of it showing.
  const box = (await slider(page).boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const middle = (await mumbai(page).textContent()) ?? '';
  expect(middle).toMatch(/^(1|2):\d\d AM$/);
  const shown = await events(page).count();
  expect(shown).toBeGreaterThan(0);
  expect(shown).toBeLessThan(7);

  // The arrow keys move one minute at a time.
  await toStart(page);
  await page.keyboard.press('ArrowRight');
  await expect(mumbai(page)).toHaveText('9:31 PM');
  await expect(events(page)).toHaveCount(1);
  await expect(events(page).first()).toContainText('Hello, may I submit my final transcript on Monday, July 19?');
});

test('each of the three problems can be picked and plays its own night', async ({ page }) => {
  await page.goto('/demo');
  await toEnd(page);

  await page.getByRole('button', { name: /Bank account/ }).click();
  await expect(page.getByRole('button', { name: /Bank account/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText("Sent: “Wednesday at 2 PM works for Asha. Sent by Asha's assistant while she is offline.”")).toBeVisible();
  await expect(page.locator('[data-event="them"]').filter({ hasText: 'Unknown sender' })).toContainText('Pay a refundable deposit of $150 today to hold your slot');
  await expect(page.locator('[data-event="stop"]')).toHaveText(/Different address, and it asks for money\. I did not answer\./);
  await expect(page.locator('[data-event="done"]')).toContainText('Bank visit booked. August 11, 2 PM. Ignored a fake deposit email. Nothing needs you.');
  await expect(page.getByTestId('limits')).toContainText('Any time from August 11 to 13');
  await expect(page.getByTestId('plan')).toContainText('Email the branch');

  await page.getByRole('button', { name: /Find roommates/ }).click();
  await expect(page.getByRole('button', { name: /Find roommates/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Meera answered all six questions. Fits all four. Differs: has guests most weekends.')).toBeVisible();
  await expect(page.getByText('Daniel answered all six questions. Fits three of four. $1,800, over your limit by $200.')).toBeVisible();
  await expect(page.locator('[data-event="them"]')).toContainText('I have a room. Send a deposit today.');
  await expect(page.locator('[data-event="stop"]')).toContainText("They offered a room and asked for a deposit today. I did not answer, and they can't write again.");
  await expect(page.locator('[data-event="done"]')).toContainText('Two people fit. You choose who to talk to. One more is close. I blocked one person.');
  await expect(page.getByTestId('limits')).toContainText('Up to $1,600, no smoking, quiet after 11, August move-in');
  await expect(page.getByTestId('plan')).toContainText('Post one link');

  await page.getByRole('button', { name: /University office/ }).click();
  await expect(page.locator('[data-event="done"]')).toContainText('Transcript deadline moved.');
});

test('changing a limit changes what happens in the night', async ({ page }) => {
  await page.goto('/demo');
  await toEnd(page);
  await expect(page.getByText(/N00000000/)).toHaveCount(1);

  // Student ID off: the agent holds at the first reply and the ID never leaves.
  const studentId = page.getByRole('button', { name: 'Share her student ID number' });
  await expect(studentId).toHaveAttribute('aria-pressed', 'true');
  await studentId.click();
  await expect(studentId).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByText('I stopped here. Student ID number is not approved for this job. I sent a holding note and saved this for you.')).toBeVisible();
  await expect(page.getByText(/N00000000/)).toHaveCount(0);
  await expect(page.locator('[data-event="ai"]')).toHaveCount(0);
  await expect(page.getByTestId('limits')).toContainText('Name, program');
  await expect(page.getByTestId('limits')).not.toContainText('student ID number');
  await expect(page.locator('[data-event="done"]')).toContainText('Two decisions need you');

  // Back on: the answer goes out again.
  await studentId.click();
  await expect(studentId).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText(/N00000000/)).toHaveCount(1);

  // No backup approved: the plan has no branch to drop.
  await page.getByRole('button', { name: 'Offer an unofficial copy if they say no' }).click();
  await expect(page.getByTestId('plan')).toContainText('No: Pause, and ask you');
  await expect(page.getByTestId('plan').locator('[data-plan="dropped"]')).toHaveCount(0);

  // Roommates: a higher budget limit lets the near miss in.
  await page.getByRole('button', { name: /Find roommates/ }).click();
  await expect(page.locator('[data-event="done"]')).toContainText('Two people fit.');
  await page.getByRole('button', { name: 'Raise her budget limit to $1,800' }).click();
  await expect(page.locator('[data-event="done"]')).toContainText('Three people fit.');
  await expect(page.getByText('Daniel answered all six questions. Fits all four.')).toBeVisible();

  // Bank: without leave to agree to a visit, it holds instead of taking a time.
  await page.getByRole('button', { name: /Bank account/ }).click();
  await expect(page.getByText(/Wednesday at 2 PM works for Asha/)).toHaveCount(1);
  await page.getByRole('button', { name: 'Agree to a visit in the three days after she lands' }).click();
  await expect(page.getByText(/Wednesday at 2 PM works for Asha/)).toHaveCount(0);
  await expect(page.getByText(/which is outside what you said I may agree to/)).toBeVisible();
});

test('Play, Pause and the slider work with the keyboard alone', async ({ page }) => {
  await page.clock.install({ time: new Date('2027-07-15T16:00:00Z') });
  await page.goto('/demo');
  await page.clock.pauseAt(new Date('2027-07-15T16:01:00Z'));
  await play(page).focus();
  const outline = await play(page).evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(outline).not.toBe('none');
  await page.keyboard.press('Space');
  await expect(play(page)).toHaveText('Pause');
  await page.clock.runFor(1_000);
  await expect(mumbai(page)).toHaveText('1:44 AM');
  await page.keyboard.press('Enter');
  await expect(play(page)).toHaveText('Play');
  await page.keyboard.press('Tab');
  await expect(slider(page)).toBeFocused();
  await page.keyboard.press('End');
  await expect(mumbai(page)).toHaveText('7:00 AM');
  await expect(play(page)).toHaveText('Replay');
});

test('the route refuses limits the demo does not offer', async ({ request }) => {
  const good = await request.get('/api/demo/night?scenario=bank&on=visit');
  expect(good.status()).toBe(200);
  const recording = (await good.json()) as { scenario: string; standIn: boolean; events: unknown[] };
  expect(recording.scenario).toBe('bank');
  expect(recording.standIn).toBe(true);
  expect(recording.events.length).toBeGreaterThan(4);

  for (const bad of ['scenario=bank&on=pay_the_deposit', 'scenario=university&on=student_id,student_id', 'scenario=visa', 'scenario=roommates&on=religion']) {
    const r = await request.get(`/api/demo/night?${bad}`);
    expect(r.status(), bad).toBe(400);
    expect(((await r.json()) as { error: string }).error.length, bad).toBeGreaterThan(10);
  }
});

test.describe('with reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('nothing moves by itself: the whole night is shown and the button steps through it', async ({ page }) => {
    await page.goto('/demo');
    await expect(mumbai(page)).toHaveText('7:00 AM');
    await expect(events(page)).toHaveCount(7);
    await expect(play(page)).toHaveText('Start again');

    await play(page).click();
    await expect(mumbai(page)).toHaveText('9:30 PM');
    await expect(events(page)).toHaveCount(0);
    await expect(play(page)).toHaveText('Next step');

    await play(page).click();
    await expect(mumbai(page)).toHaveText('9:31 PM');
    await expect(events(page)).toHaveCount(1);
    await play(page).click();
    await expect(mumbai(page)).toHaveText('1:10 AM');
    await expect(events(page)).toHaveCount(2);

    // Left alone, it stays where it is.
    await page.waitForTimeout(1_500);
    await expect(mumbai(page)).toHaveText('1:10 AM');
  });
});
