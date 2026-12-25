// Two numbers for the improvement loop's score table: npm run measure
//
//  - seconds to first open: how long a phone that has never opened the app waits for the first
//    screen. Measured on the phone build with nothing behind it, on the Android profile, with
//    the processor slowed four times to stand in for a phone.
//  - pages reachable without the Simulation panel: starting at the front door and following
//    only links a visitor can see outside that panel, how many of the app's screens can be reached.
//
// It builds the phone app first, so it measures the code as it is now.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { bin, root, toolEnv } from './env.mjs';

Object.assign(process.env, toolEnv());
const built = spawnSync(bin('vite'), ['build', '--config', 'phone/vite.config.ts', '--logLevel', 'error'], { cwd: root, env: process.env, stdio: 'inherit' });
if (built.status !== 0) process.exit(1);
const { preview } = await import('vite');
const { chromium, devices } = await import('@playwright/test');

const PORT = 3261;
const base = `http://127.0.0.1:${PORT}`;
const server = await preview({ configFile: path.join(root, 'phone', 'vite.config.ts'), preview: { port: PORT, host: '127.0.0.1', strictPort: true }, logLevel: 'error' });
const browser = await chromium.launch({ channel: 'chromium', args: ['--disable-gpu'] });

// ---- seconds to first open: three fresh phones, the middle one counts ----
const times = [];
let firstPaint = null;
for (let i = 0; i < 3; i++) {
  const context = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const t0 = Date.now();
  await page.goto(base + '/');
  // Something on screen at all (the waiting screen counts), then the first real screen.
  await page.locator('h1').first().waitFor({ timeout: 120_000 });
  const something = Date.now() - t0;
  await page.locator('[data-screen]').first().waitFor({ timeout: 120_000 });
  times.push((Date.now() - t0) / 1000);
  if (i === 1) firstPaint = something / 1000;
  await context.close();
}
times.sort((a, b) => a - b);
const firstOpen = Number(times[1].toFixed(1));

// ---- pages reachable without the Simulation panel ----
const SCREENS = ['/check-in', '/tonight', '/handoff', '/morning', '/deadlines', '/banks', '/phone', '/visa', '/facts', '/results', '/results/proactive', '/demo', '/roommates/new', '/friends/new', '/install'];
const context = await browser.newContext({ ...devices['Pixel 7'] });
const page = await context.newPage();
await page.goto(base + '/');
await page.locator('[data-screen]').first().waitFor({ timeout: 120_000 });
const seen = new Set();
const queue = [new URL(page.url()).pathname];
while (queue.length > 0 && seen.size < 80) {
  const at = queue.shift();
  if (seen.has(at)) continue;
  seen.add(at);
  await page.evaluate((to) => {
    window.history.pushState(null, '', to);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, at);
  await page.waitForFunction((to) => window.location.pathname === to.split('?')[0] && !!document.querySelector('h1'), at, { timeout: 60_000 }).catch(() => {});
  await page.waitForTimeout(250);
  // Links a visitor can see and tap, not counting anything inside the Simulation panel.
  const links = await page.evaluate(() =>
    [...document.querySelectorAll('a[href^="/"]')]
      .filter((a) => !a.closest('.simbar') && a.getClientRects().length > 0)
      .map((a) => new URL(a.href).pathname),
  );
  for (const l of links) if (!seen.has(l)) queue.push(l);
}
const reachable = SCREENS.filter((s) => seen.has(s));
const notReachable = SCREENS.filter((s) => !seen.has(s));
await browser.close();
await server.close();

const out = { measuredAt: new Date().toISOString(), secondsToFirstOpen: firstOpen, secondsToAnythingOnScreen: firstPaint, pagesReachableWithoutSimulationPanel: reachable.length, ofPages: SCREENS.length, notReachable };
fs.writeFileSync(path.join(root, 'report', 'loop-metrics.json'), JSON.stringify(out, null, 2) + '\n');
console.log(`first open: ${firstOpen} s (something on screen after ${firstPaint} s) | pages reachable without the Simulation panel: ${reachable.length} of ${SCREENS.length}`);
console.log('not reachable:', notReachable.join(' ') || 'none');
process.exit(0);
