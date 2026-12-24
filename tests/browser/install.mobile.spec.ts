// The app as a phone sees it. This file runs twice: once on Chrome's engine with an Android
// phone's screen, touch and name, and once on Safari's engine (WebKit) with an iPhone's.
//
// What it shows: the app has what a phone needs before it offers to install it, and the
// whole night can be done by touch on both engines. What it cannot show: a real phone.
// These are stand-ins on a Mac. See MORNING-REPORT.md for the two-phone check that is left.
import { expect, test, type Page } from '@playwright/test';
import { expectNoSidewaysScroll, resetExample } from './helpers';

const GOAL = 'Ask the registrar if I can submit my final transcript on Monday. My college releases it on Saturday.';

/** The width and height written in a PNG file's own header. */
function pngSize(body: Buffer): { width: number; height: number } {
  expect(body.subarray(1, 4).toString('latin1'), 'a PNG file').toBe('PNG');
  return { width: body.readUInt32BE(16), height: body.readUInt32BE(20) };
}

test('the page tells a phone how to install it: name, colours, icons and full-screen mode', async ({ page }) => {
  await page.goto('/check-in');
  const head = (selector: string, attribute: string) => page.locator(`head ${selector}`).first().getAttribute(attribute);
  expect(await head('link[rel="manifest"]', 'href')).toBe('/manifest.webmanifest');
  expect((await head('meta[name="theme-color"]', 'content'))?.toLowerCase()).toBe('#0f2a30');
  expect(await head('meta[name="viewport"]', 'content')).toContain('viewport-fit=cover');
  // For an iPhone's "Add to Home Screen".
  expect(await head('link[rel="apple-touch-icon"]', 'href')).toBe('/icons/apple-touch-icon.png');
  expect(await head('meta[name="apple-mobile-web-app-title"]', 'content')).toBe('Night Shift');
  expect(await head('meta[name="apple-mobile-web-app-status-bar-style"]', 'content')).toBe('black-translucent');
  expect(await page.locator('head meta[name="mobile-web-app-capable"], head meta[name="apple-mobile-web-app-capable"]').first().getAttribute('content')).toBe('yes');
  // Phone numbers on these screens are never turned into tap-to-call links.
  expect(await head('meta[name="format-detection"]', 'content')).toContain('telephone=no');
});

test('the manifest and every icon it names are really there, at the size they claim', async ({ request }) => {
  const res = await request.get('/manifest.webmanifest');
  expect(res.ok()).toBe(true);
  expect(res.headers()['content-type']).toContain('application/manifest+json');
  const manifest = (await res.json()) as { name: string; short_name: string; start_url: string; scope: string; display: string; icons: { src: string; sizes: string; type: string; purpose: string }[] };
  expect(manifest.name).toBe('Night Shift');
  expect(manifest.short_name.length).toBeLessThanOrEqual(12);
  expect(manifest.display).toBe('standalone');
  // The home-screen icon always opens the front door, never a job or a friend link.
  expect(manifest.start_url).toBe('/');
  expect(manifest.scope).toBe('/');
  // What Android asks for: a 192 and a 512 pixel PNG, and one that survives being cut to a circle.
  expect(manifest.icons.filter((i) => i.purpose === 'any').map((i) => i.sizes).sort()).toEqual(['192x192', '512x512']);
  expect(manifest.icons.filter((i) => i.purpose === 'maskable').map((i) => i.sizes)).toEqual(['512x512']);
  for (const icon of [...manifest.icons, { src: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png', purpose: 'iphone' }]) {
    const file = await request.get(icon.src);
    expect(file.status(), icon.src).toBe(200);
    expect(file.headers()['content-type'], icon.src).toBe('image/png');
    const [w, h] = icon.sizes.split('x').map(Number);
    expect(pngSize(await file.body()), icon.src).toEqual({ width: w, height: h });
  }
});

test('the start address opens the app, and the install help says how without pretending to install', async ({ page, request }) => {
  await resetExample(request);
  await page.goto('/');
  await expect(page).toHaveURL(/\/check-in$/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Evening, Asha.');

  await page.getByRole('button', { name: 'Controls' }).tap();
  await page.getByRole('link', { name: 'Put it on your phone' }).tap();
  await expect(page).toHaveURL(/\/install$/);
  await expect(page.getByRole('heading', { name: 'Put it on your phone' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'On Android' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'On an iPhone' })).toBeVisible();
  await expect(page.getByText('Not from this computer yet.')).toBeVisible();
  // The phone's browser does the installing. There is no button of ours that claims to.
  await expect(page.getByRole('button', { name: /install/i })).toHaveCount(0);
  await expectNoSidewaysScroll(page, 'install help');
  // Opened from the home screen there is no browser Back button, so the page has its own.
  await page.getByRole('link', { name: 'Back' }).tap();
  await expect(page).toHaveURL(/\/check-in$/);
});

async function fieldsAreReadable(page: Page, name: string): Promise<void> {
  // An iPhone zooms the page in on any field whose text is smaller than 16px.
  const small = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), textarea, select')]
      .filter((el) => el.offsetParent !== null && parseFloat(getComputedStyle(el).fontSize) < 16)
      .map((el) => `${el.tagName.toLowerCase()}#${el.id || el.getAttribute('name') || '?'} ${getComputedStyle(el).fontSize}`),
  );
  expect(small, `fields with text under 16px on ${name}`).toEqual([]);
}

test('a whole night by touch: check-in, handoff, plan, limits, the night, and the morning decision', async ({ page, request }) => {
  await resetExample(request);
  await page.goto('/');
  await expect(page.getByTestId('sim-time')).toHaveText('Thu 9:00 PM, Mumbai');
  await expectNoSidewaysScroll(page, 'check-in');

  await page.getByRole('link', { name: 'Look it over' }).first().tap();
  await expect(page).toHaveURL(/\/handoff\?/);
  await fieldsAreReadable(page, 'handoff');
  await page.getByLabel('Say it or type it').fill(GOAL);
  await expect(page.getByRole('heading', { name: 'One thing I need first' })).toBeVisible();
  await expectNoSidewaysScroll(page, 'handoff');
  await page.getByRole('button', { name: 'Make a plan' }).tap();

  await expect(page).toHaveURL(/\/jobs\/[^/]+\/plan$/);
  await expect(page.getByRole('heading', { name: "Here's my plan" })).toBeVisible();
  await expectNoSidewaysScroll(page, 'plan');
  await page.getByRole('link', { name: 'Set my limits' }).tap();

  await expect(page).toHaveURL(/\/brief$/);
  const chip = page.getByRole('button', { name: 'Student ID number' });
  await expect(chip).toHaveAttribute('aria-pressed', 'false');
  await chip.tap();
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  await expectNoSidewaysScroll(page, 'night brief');
  await page.getByRole('button', { name: 'Approve and go to sleep' }).tap();

  await expect(page).toHaveURL(/\/tonight$/);
  await expect(page.getByRole('heading', { name: "I'm working on three things" })).toBeVisible();
  await expectNoSidewaysScroll(page, 'tonight');

  // Time only moves when she skips ahead. On a phone the controls are folded away at the top.
  await page.getByRole('button', { name: 'Controls' }).tap();
  await page.getByRole('button', { name: 'Skip to morning' }).tap();
  await expect(page).toHaveURL(/\/morning$/);
  await expect(page.getByTestId('sim-time')).toHaveText('Fri 7:00 AM, Mumbai');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('One decision needs you');
  await expect(page.getByText('The registrar wants a passport scan by email.')).toBeVisible();
  await expectNoSidewaysScroll(page, 'morning');

  await page.getByRole('link', { name: 'Ask for a secure upload link' }).tap();
  await expect(page).toHaveURL(/\/conversation\?/);
  const reply = page.getByLabel(/Your answer/);
  await expect(reply).toHaveValue('Hello, is there a secure upload link I can use for my passport scan? I would rather not send it by email. Thank you, Asha');
  await fieldsAreReadable(page, 'conversation');
  await expectNoSidewaysScroll(page, 'conversation');
  await page.getByRole('button', { name: 'Send this as me' }).tap();
  await expect(page.getByText('Hello, is there a secure upload link I can use for my passport scan?').first()).toBeVisible();
  // Nothing about a passport was ever sent by the agent itself.
  await expect(page.getByText('I stopped here.')).toBeVisible();
});

test('every screen fits the phone and its fields are large enough to tap into without the page zooming', async ({ page, request }) => {
  await resetExample(request);
  for (const path of ['/check-in', '/tonight', '/handoff', '/morning', '/deadlines', '/banks', '/phone', '/visa', '/facts', '/results', '/install', '/demo', '/roommates/new', '/friends/new?playbook=arrival']) {
    await page.goto(path);
    await expect(page.locator('h1').first()).toBeVisible();
    await expectNoSidewaysScroll(page, path);
    await fieldsAreReadable(page, path);
  }
});
