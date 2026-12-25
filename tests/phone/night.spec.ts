// The phone app: the build that runs entirely on the phone. These tests load the built
// files with nothing behind them and use the app by touch. Each test starts like a phone
// that has never opened the app: empty storage, so the app builds the example evening itself.
//
// They run twice: on Chrome's engine with an Android phone's profile (what the Android app
// shows its screens with) and on Safari's engine with an iPhone's.
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { expectClean, goInApp, handOffTheRegistrar, noSidewaysScroll, skip, watch } from './helpers';

test('first opening: with no server at all, the app builds the example evening by itself', async ({ page, baseURL }) => {
  const seen = watch(page, baseURL!);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Evening, Asha.', { timeout: 90_000 });
  await expect(page).toHaveURL(/\/check-in$/);
  await expect(page.getByTestId('sim-time')).toHaveText('Thu 9:00 PM, Mumbai');
  await expect(page).toHaveTitle('Evening check-in · Night Shift');
  await noSidewaysScroll(page, 'check-in');
  expectClean(seen);
});

test('a whole night by touch, start to finish, inside the app', async ({ page, baseURL }) => {
  const seen = watch(page, baseURL!);
  await page.goto('/');
  await handOffTheRegistrar(page);
  await expect(page).toHaveURL(/\/tonight$/);

  await skip(page, 'Skip to morning');
  await expect(page).toHaveURL(/\/morning$/);
  await expect(page.getByTestId('sim-time')).toHaveText('Fri 7:00 AM, Mumbai');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('One decision needs you');
  await expect(page.getByText('The registrar wants a passport scan by email.')).toBeVisible();
  await expect(page.getByText('Transcript deadline moved')).toBeVisible();

  // The agent stopped at the passport request, by itself, during the night.
  await page.getByRole('link', { name: 'Ask for a secure upload link' }).tap();
  await expect(page.getByText('I stopped here.')).toBeVisible();
  await expect(page.getByText("It's N00000000, MS in Management.", { exact: false }).first()).toBeVisible();
  await expect(page.getByText('Thanks. Please also email a scan of your passport.')).toBeVisible();
  const reply = page.getByLabel(/Your answer/);
  await expect(reply).toHaveValue('Hello, is there a secure upload link I can use for my passport scan? I would rather not send it by email. Thank you, Asha');
  await page.getByRole('button', { name: 'Send this as me' }).tap();
  await expect(page.locator('[data-entry="sent"]')).toHaveCount(4);
  await noSidewaysScroll(page, 'conversation');
  expectClean(seen);
});

test('what she did is still there after the app is closed and opened again', async ({ page, context, baseURL }) => {
  await page.goto('/');
  await handOffTheRegistrar(page);
  await skip(page, 'Skip 1 hour');
  await expect(page.getByTestId('sim-time')).toHaveText('Thu 10:00 PM, Mumbai');
  await page.close();

  // A new page in the same phone: the same saved storage, nothing else carried over.
  const again = await context.newPage();
  const seen = watch(again, baseURL!);
  await again.goto('/tonight');
  await expect(again.getByRole('heading', { name: "I'm working on three things" })).toBeVisible({ timeout: 90_000 });
  await expect(again.getByTestId('sim-time')).toHaveText('Thu 10:00 PM, Mumbai');
  await expect(again.locator('[data-job="Registrar"]')).toBeVisible();
  expectClean(seen);
});

test('Start over wipes what was saved and rebuilds the example evening', async ({ page }) => {
  await page.goto('/');
  await handOffTheRegistrar(page);
  await expect(page.locator('[data-job="Registrar"]')).toHaveCount(1);

  await page.getByRole('button', { name: 'Controls' }).tap();
  await page.getByRole('button', { name: 'Start over' }).tap();
  await expect(page.getByTestId('sim-time')).toHaveText('Thu 9:00 PM, Mumbai', { timeout: 90_000 });
  await page.goto('/tonight');
  await expect(page.locator('h1').first()).toBeVisible();
  await expect(page.locator('[data-job="Registrar"]')).toHaveCount(0);
  // And it is still gone after closing and opening the app.
  await page.reload();
  await expect(page.locator('h1').first()).toBeVisible();
  await expect(page.locator('[data-job="Registrar"]')).toHaveCount(0);
});

test('Stop everything works at once, and nothing more goes out for the rest of the night', async ({ page }) => {
  await page.goto('/');
  await handOffTheRegistrar(page);
  await page.getByRole('button', { name: 'Stop everything' }).tap();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Everything is stopped');
  await expect(page.getByText('You stopped everything. Nothing is being sent.')).toBeVisible();

  await skip(page, 'Skip to morning');
  await page.goto('/tonight');
  await page.locator('[data-job="Registrar"]').tap();
  await page.getByRole('link', { name: 'See the whole conversation' }).tap();
  // Her own first email, and nothing after it: no answer to the registrar, no student ID.
  await expect(page.locator('[data-entry="sent"]')).toHaveCount(1);
  await expect(page.getByText(/N00000000/)).toHaveCount(0);
});

test('every screen opens inside the app, fits the phone, and finds all its files', async ({ page, baseURL }) => {
  const seen = watch(page, baseURL!);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Evening, Asha.', { timeout: 90_000 });
  const screens: [string, RegExp | string][] = [
    ['/check-in', /Evening, Asha\./],
    ['/tonight', /./],
    ['/handoff', 'What should I handle tonight?'],
    ['/morning', /./],
    ['/deadlines', 'Deadlines'],
    ['/banks', 'Banks near you'],
    ['/phone', /./],
    ['/visa', 'Visa reminders'],
    ['/facts', 'My facts and limits'],
    ['/results', /./],
    ['/results/proactive', /./],
    ['/demo', 'Watch an AI agent work the night shift'],
    ['/roommates/new', /./],
    ['/friends/new?playbook=arrival', /./],
    ['/install', 'About this app'],
  ];
  for (const [path, heading] of screens) {
    await goInApp(page, path);
    await expect(page, path).toHaveURL(new RegExp(`${path.split('?')[0]}(\\?.*)?$`));
    await expect(page.locator('h1').first(), path).toHaveText(heading, { timeout: 60_000 });
    await noSidewaysScroll(page, path);
    const small = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), textarea, select')]
        .filter((el) => el.offsetParent !== null && parseFloat(getComputedStyle(el).fontSize) < 16)
        .map((el) => `${el.tagName.toLowerCase()}#${el.id || '?'} ${getComputedStyle(el).fontSize}`),
    );
    expect(small, `fields with text under 16px on ${path}`).toEqual([]);
  }
  // An address that is no screen says so, and still has a way back.
  await goInApp(page, '/this-page-does-not-exist');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('link').first()).toBeVisible();
  expectClean(seen);
});

test("a job's own screens open at their own address, and the phone's Back goes back", async ({ page }) => {
  await page.goto('/');
  await handOffTheRegistrar(page);
  await page.locator('[data-job="Registrar"]').tap();
  await expect(page).toHaveURL(/\/jobs\/[^/]+$/);
  const job = page.url();
  await page.getByRole('link', { name: 'See the whole conversation' }).tap();
  await expect(page).toHaveURL(/\/conversation$/);
  await expect(page.locator('[data-entry="sent"]')).toHaveCount(1);

  // Closing and opening the app on this very screen brings it back.
  await page.reload();
  await expect(page.locator('[data-entry="sent"]')).toHaveCount(1, { timeout: 90_000 });
  // Android's Back button steps back through the screens.
  await page.goBack();
  await expect(page).toHaveURL(job);
  await expect(page.getByRole('link', { name: 'See the whole conversation' })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/tonight$/);
  await expect(page.getByRole('heading', { name: "I'm working on three things" })).toBeVisible();
});

test('a friend link stays on this phone, and the app says so and offers no way to share it', async ({ page }) => {
  await page.goto('/roommates/new');
  await expect(page.getByRole('heading', { name: 'Your roommate link' })).toBeVisible({ timeout: 90_000 });
  await expect(page.getByText('This link only works on this phone.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Share', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Open WhatsApp instead' })).toHaveCount(0);

  // She can still see what a friend would see, and answer as one.
  await page.getByRole('link', { name: 'See what a friend would see' }).tap();
  await expect(page).toHaveURL(/\/l\/[bcdfghjkmnpqrstvwxz2-9]{40}$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText("Asha is asleep. I'm her AI assistant.");
  await page.getByLabel('Your first name').fill('Priya');
  await page.getByRole('button', { name: 'Start' }).tap();
  await expect(page.getByText('Question 1 of 6')).toBeVisible();
  // The visitor is remembered on this phone, as a browser would remember them.
  await page.reload();
  await expect(page.getByText('Question 1 of 6')).toBeVisible({ timeout: 90_000 });
});

test('demo night plays inside the app, with its data worked out on the phone', async ({ page, baseURL }) => {
  const seen = watch(page, baseURL!);
  await page.goto('/demo');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Watch an AI agent work the night shift', { timeout: 90_000 });
  await expect(page.getByText("Monday is fine. What's your student ID number and program?")).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId('limits')).toContainText('Passport scans, government ID numbers, bank details, payments');
  await expect(page.getByText('The AI in this demo is a scripted stand-in that follows keyword rules. The real model has not been tested yet.')).toBeVisible();
  expectClean(seen);
});

test('the app does not go online: it refuses any address but its own, and carries no real-AI code', async ({ page, request }) => {
  await page.goto('/install');
  await expect(page.getByRole('heading', { name: 'About this app' })).toBeVisible({ timeout: 90_000 });
  await expect(page.getByText('It is a simulation.')).toBeVisible();
  await expect(page.getByText('this app does not go online at all', { exact: false })).toBeVisible();
  // Asked from inside the page to fetch something from the internet, the app says no before anything leaves.
  const answer = await page.evaluate(() => fetch('https://example.com/').then(() => 'fetched', (e: unknown) => String(e)));
  expect(answer).toContain('The phone app does not go online');
  // The Simulation bar says what is running.
  await page.getByRole('button', { name: 'Controls' }).tap();
  await expect(page.getByText('The AI itself has not been tested yet.', { exact: false })).toBeVisible();

  // Nothing in the app's code can call a real AI model: the adapter and its library are not in the bundle.
  const html = await (await request.get('/')).text();
  const scripts = [...html.matchAll(/src="([^"]+\.js)"/g)].map((m) => m[1]);
  expect(scripts.length).toBeGreaterThan(0);
  for (const src of scripts) {
    const code = await (await request.get(src)).text();
    expect(code.length).toBeGreaterThan(100_000);
    expect(code.toLowerCase()).not.toContain('anthropic');
    expect(code).not.toContain('x-api-key');
  }
});

test('the main screens pass the accessibility checks in the phone build too', async ({ page }) => {
  await page.goto('/');
  await handOffTheRegistrar(page);
  for (const path of ['/check-in', '/tonight', '/install']) {
    await page.goto(path);
    await expect(page.locator('h1').first()).toBeVisible();
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.help}`), `accessibility problems on ${path}`).toEqual([]);
  }
});
