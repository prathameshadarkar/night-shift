// Takes the screenshots in report/screens/ and puts each designed screen next to its design.
// Not part of `npm run verify`. Run with: npm run screens
//
// Each designed screen is captured at the design's own size (390px wide at 2x, or 1280px for demo night),
// in the same state the design shows, so the two pictures can be compared directly.
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { advanceTo, MOMENTS, resetExample, settle } from './helpers';

const OUT = path.join(process.cwd(), 'report', 'screens');
const GOAL = 'Ask the registrar if I can submit my final transcript on Monday. My college releases it on Saturday.';

type Shot = { file: string; design: string | null; title: string };
const shots: Shot[] = [];

async function capture(page: Page, file: string, design: string | null, title: string, height: number): Promise<void> {
  await page.setViewportSize({ width: 390, height });
  await settle(page);
  await page.evaluate(() => document.fonts.ready);
  const screen = page.locator('main.screen').first();
  await screen.screenshot({ path: path.join(OUT, `${file}.png`) });
  shots.push({ file, design, title });
  // The same screen on a 360px phone and on a laptop, whole page.
  await page.setViewportSize({ width: 360, height: 780 });
  await settle(page);
  await page.screenshot({ path: path.join(OUT, '360', `${file}.png`), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await settle(page);
  await page.screenshot({ path: path.join(OUT, 'laptop', `${file}.png`), fullPage: true });
  await page.setViewportSize({ width: 390, height });
  await settle(page);
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(() => {
  for (const dir of [OUT, path.join(OUT, '360'), path.join(OUT, 'laptop'), path.join(OUT, 'compare')]) fs.mkdirSync(dir, { recursive: true });
});

test('screenshots of every screen, in the states the designs show', async ({ page, request }) => {
  test.setTimeout(600_000);
  await resetExample(request);

  // 9:30 PM Thursday: handoff, plan, night brief.
  await advanceTo(request, '2027-07-15T16:00:00Z');
  await page.goto('/handoff');
  await page.getByLabel('Say it or type it').fill(GOAL);
  await expect(page.getByRole('heading', { name: 'One thing I need first' })).toBeVisible();
  await page.getByLabel('Say it or type it').blur();
  await capture(page, '02-handoff', '02-Handoff.png', 'Handoff', 900);

  await page.getByRole('button', { name: 'Make a plan' }).click();
  await expect(page).toHaveURL(/\/plan$/);
  await capture(page, '03-plan', '03-Plan.png', "The agent's plan", 900);

  await page.getByRole('link', { name: 'Set my limits' }).click();
  await expect(page).toHaveURL(/\/brief$/);
  await page.getByRole('button', { name: 'Student ID number' }).click();
  await capture(page, '04-night-brief', '04-NightBrief.png', 'Night brief', 900);
  await advanceTo(request, '2027-07-15T16:01:00Z');
  await page.getByRole('button', { name: 'Approve and go to sleep' }).click();
  await expect(page).toHaveURL(/\/tonight$/);

  // 1:13 AM Friday: the agent has just answered the first reply.
  await advanceTo(request, '2027-07-15T19:43:00Z');
  await page.reload();
  await page.locator('[data-job="Registrar"]').click();
  await expect(page.getByText('They replied at 1:10 AM')).toBeVisible();
  await capture(page, '05-working', '05-Working.png', 'The agent at work', 900);

  // 1:32 AM: Tonight and the conversation.
  await advanceTo(request, MOMENTS.tonight);
  await page.goto('/tonight');
  await capture(page, '01-tonight', '01-Main.png', 'Tonight (live status)', 984);
  await page.locator('[data-job="Registrar"]').click();
  await page.getByRole('link', { name: 'See the whole conversation' }).click();
  await expect(page.getByText('All times are Mumbai time')).toBeVisible();
  await capture(page, '06-conversation', '06-Conversation.png', 'Conversation with decision log', 930);

  // 7:00 AM: the morning report, the shortlist and the bank finder.
  await advanceTo(request, MOMENTS.morning);
  await page.goto('/morning');
  await capture(page, '07-morning', '07-Morning.png', 'Morning report', 1010);

  const shortlist = page.getByRole('link', { name: /Two roommates fit/ });
  if ((await shortlist.count()) > 0) {
    await shortlist.click();
    await expect(page).toHaveURL(/\/shortlist$/);
    await capture(page, '10-roommates', '10-Roommates.png', 'Roommate shortlist', 1236);
  }

  for (const extra of [
    { path: '/banks', file: '11-bank-finder', design: '11-BankFinder.png' as string | null, title: 'Bank finder', height: 970 },
    { path: '/deadlines', file: '13-deadlines', design: null, title: 'Deadlines (not designed)', height: 900 },
    { path: '/visa', file: '14-visa', design: null, title: 'Visa alerts (not designed)', height: 900 },
    { path: '/facts', file: '15-facts', design: null, title: 'My facts and limits (not designed)', height: 900 },
    { path: '/install', file: '16-install', design: null, title: 'Put it on your phone (not designed)', height: 900 },
  ]) {
    const response = await page.goto(extra.path);
    if (response && response.status() === 200 && (await page.locator('main.screen').count()) > 0) await capture(page, extra.file, extra.design, extra.title, extra.height);
  }

  // 9:00 PM Friday: the evening check-in from the designs.
  await advanceTo(request, MOMENTS.nextEvening);
  await page.goto('/check-in');
  await capture(page, '08-check-in', '08-CheckIn.png', 'Evening check-in', 1080);

  // What a friend sees. The link's address comes from the app, never from this test.
  const linkFile = path.join(process.cwd(), 'report', 'tmp', 'example-link.txt');
  const response = await page.goto('/api/test/example-link').catch(() => null);
  if (response && response.status() === 200) {
    const { path: linkPath } = (await response.json()) as { path: string };
    fs.writeFileSync(linkFile, linkPath);
    // The design shows question 3 of 6 with "After 11 PM" picked.
    await page.setViewportSize({ width: 390, height: 980 });
    await settle(page);
    await page.goto(linkPath);
    await page.getByLabel('Your first name').fill('Priya');
    await page.getByRole('button', { name: 'Start' }).click();
    await page.getByRole('radio', { name: 'Up to $1,500', exact: true }).check();
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByText('Question 2 of 6')).toBeVisible();
    await page.getByRole('radio', { name: 'No', exact: true }).check();
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByText('Question 3 of 6')).toBeVisible();
    await page.getByRole('radio', { name: 'After 11 PM', exact: true }).check();
    await capture(page, '09-friend-link', '09-FriendLink.png', 'Link page (what a friend sees)', 980);
  }

  fs.writeFileSync(path.join(OUT, 'shots.json'), JSON.stringify(shots, null, 2));
});
