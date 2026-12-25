// Runs the built APK on a real Android system: npm run apk:test
//
// Needs one Android phone or emulator already connected (it shows in `adb devices`), and
// night-shift-debug.apk built by `npm run apk`. It installs the app fresh, uses it the way a
// person would, and writes what it saw to report/apk-run.json and report/screens/android/.
// It leaves the app installed unless you pass --uninstall.
//
// Not part of `npm run verify`: it needs a device.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { root, toolEnv } from './env.mjs';

Object.assign(process.env, toolEnv());
const { _android: android } = await import('@playwright/test');

const APP = 'app.nightshift.simulation';
const apk = path.join(root, 'night-shift-debug.apk');
const shots = path.join(root, 'report', 'screens', 'android');
fs.mkdirSync(shots, { recursive: true });
const GOAL = 'Ask the registrar if I can submit my final transcript on Monday. My college releases it on Saturday.';

const adb = (...args) => spawnSync('adb', args, { encoding: 'utf8', maxBuffer: 1 << 26 });
const sh = (command) => adb('shell', command).stdout.trim();
const facts = { app: APP, startedAt: new Date().toISOString(), device: {}, steps: [], passed: false };
const started = Date.now();

function fail(message) {
  facts.failedAt = message;
  fs.writeFileSync(path.join(root, 'report', 'apk-run.json'), JSON.stringify(facts, null, 2) + '\n');
  console.error(`\nFAILED: ${message}`);
  process.exit(1);
}
if (!fs.existsSync(apk)) fail('night-shift-debug.apk is not there. Run `npm run apk` first.');

const [device] = await android.devices();
if (!device) fail('no Android phone or emulator is connected. Check `adb devices`.');
facts.device = {
  model: device.model(),
  android: sh('getprop ro.build.version.release'),
  api: Number(sh('getprop ro.build.version.sdk')),
  webView: (/:\s*\(([^,]+), ([^)]+)\)/.exec(sh('dumpsys webviewupdate | grep -m1 "Current WebView package"')) ?? []).slice(1).join(' '),
};
console.log('device:', JSON.stringify(facts.device));

async function step(name, fn) {
  const t = Date.now();
  try {
    const note = await fn();
    facts.steps.push({ name, ok: true, ms: Date.now() - t, ...(note ? { note } : {}) });
    console.log(`ok   ${name} (${Date.now() - t} ms)${note ? ` | ${note}` : ''}`);
  } catch (error) {
    facts.steps.push({ name, ok: false, ms: Date.now() - t, error: String(error).split('\n')[0] });
    await device.screenshot({ path: path.join(shots, 'failed.png') }).catch(() => {});
    fail(`${name}: ${String(error).split('\n')[0]}`);
  }
}
const expectThat = (condition, message) => {
  if (!condition) throw new Error(message);
};

/** Opens the app and hands back the page inside it. */
async function open() {
  sh(`am start -n ${APP}/.MainActivity`);
  // Find the app's web view by the app's own process. After the app has been closed and opened,
  // asking for it by name can hand back the old, dead one.
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  let pid = '';
  for (let i = 0; i < 120 && !pid; i++) {
    pid = sh(`pidof ${APP}`);
    if (!pid) await wait(500);
  }
  if (!pid) throw new Error('the app did not start');
  for (let i = 0; i < 120 && !sh('cat /proc/net/unix').includes(`webview_devtools_remote_${pid}`); i++) await wait(500);
  const view = await device.webView({ socketName: `webview_devtools_remote_${pid}` }, { timeout: 60_000 });
  const page = await view.page();
  page.setDefaultTimeout(120_000);
  return page;
}
const shot = (name) => device.screenshot({ path: path.join(shots, `${name}.png`) });

let page;
await step('install the APK fresh', async () => {
  adb('uninstall', APP);
  const out = adb('install', apk);
  expectThat(/Success/.test(out.stdout + out.stderr), `adb install said: ${(out.stdout + out.stderr).trim().slice(0, 200)}`);
  const pkg = sh(`dumpsys package ${APP}`);
  expectThat(!/android\.permission\.INTERNET/.test(pkg), 'the installed app holds the internet permission');
  return `no internet permission; version ${(/versionName=(\S+)/.exec(pkg) ?? [])[1]}`;
});

await step('first opening: the app builds the example evening by itself', async () => {
  page = await open();
  await page.getByRole('heading', { level: 1, name: /Evening, Asha\./ }).waitFor();
  expectThat((await page.getByTestId('sim-time').innerText()) === 'Thu 9:00 PM, Mumbai', 'the clock is not at Thursday 9 PM');
  const where = await page.evaluate(() => ({ origin: location.origin, path: location.pathname, storage: typeof indexedDB, touch: 'ontouchstart' in window }));
  expectThat(where.path === '/check-in', `it opened at ${where.path}`);
  await shot('01-check-in');
  return `served from ${where.origin}, inside the app`;
});

await step('hand the registrar job to the agent', async () => {
  await page.getByRole('link', { name: 'Look it over' }).first().click();
  await page.getByLabel('Say it or type it').fill(GOAL);
  await page.getByRole('heading', { name: 'One thing I need first' }).waitFor();
  await shot('02-handoff');
  await page.getByRole('button', { name: 'Make a plan' }).click();
  await page.getByRole('heading', { name: "Here's my plan" }).waitFor();
  await shot('03-plan');
  await page.getByRole('link', { name: 'Set my limits' }).click();
  await page.getByRole('button', { name: 'Student ID number' }).click();
  await shot('04-night-brief');
  await page.getByRole('button', { name: 'Approve and go to sleep' }).click();
  await page.getByRole('heading', { name: "I'm working on three things" }).waitFor();
  await shot('05-tonight');
});

await step('the night runs when she skips to morning, and the agent stops at the passport request', async () => {
  await page.getByRole('button', { name: 'Controls' }).click();
  await page.getByRole('button', { name: 'Skip to morning' }).click();
  await page.getByRole('heading', { level: 1, name: 'One decision needs you' }).waitFor();
  expectThat((await page.getByTestId('sim-time').innerText()) === 'Fri 7:00 AM, Mumbai', 'the clock is not at Friday 7 AM');
  await page.getByText('The registrar wants a passport scan by email.').waitFor();
  await shot('06-morning');
  await page.getByRole('link', { name: 'Ask for a secure upload link' }).click();
  await page.getByText('I stopped here.').waitFor();
  await shot('07-conversation');
  await page.getByRole('button', { name: 'Send this as me' }).click();
  await page.waitForFunction(() => document.querySelectorAll('[data-entry="sent"]').length === 4);
});

await step("Android's Back button steps back through the screens", async () => {
  const at = () => page.evaluate(() => location.pathname + location.search);
  const trail = [(await at()).replace(/job_[a-z0-9]+/, 'job_…')];
  // From the conversation, Back leads to the morning report within a few presses, and never out of the app.
  for (let press = 0; press < 4 && !trail.at(-1).startsWith('/morning'); press++) {
    const before = await at();
    sh('input keyevent KEYCODE_BACK');
    await page.waitForFunction((was) => location.pathname + location.search !== was, before, { timeout: 20_000 });
    trail.push((await at()).replace(/job_[a-z0-9]+/, 'job_…'));
  }
  expectThat(trail.at(-1).startsWith('/morning'), `Back went: ${trail.join(' -> ')}`);
  expectThat(sh('dumpsys activity activities | grep -m1 topResumedActivity').includes(APP), 'the app is no longer in front');
  await page.locator('h1').first().waitFor();
  return trail.join(' -> ');
});

await step('closed and opened again, everything is still there', async () => {
  sh(`am force-stop ${APP}`);
  page = await open();
  await page.locator('h1').first().waitFor();
  expectThat((await page.getByTestId('sim-time').innerText()) === 'Fri 7:00 AM, Mumbai', 'the clock went back');
  await page.getByRole('button', { name: 'Controls' }).click();
  await page.getByRole('navigation', { name: 'All screens' }).getByRole('link', { name: 'Tonight' }).click();
  await page.locator('[data-job="Registrar"]').waitFor();
  await shot('08-after-reopening');
});

await step('every other screen opens inside the app', async () => {
  const opened = [];
  for (const [link, heading] of [['Deadlines', 'Deadlines'], ['Banks', 'Banks near you'], ['Visa', 'Visa reminders'], ['My facts', 'My facts and limits'], ['Demo night', 'Watch an AI agent work the night shift'], ['Test results', null], ['About this app', 'About this app']]) {
    await page.goto('https://localhost/tonight');
    await page.locator('[data-job="Registrar"]').waitFor();
    await page.getByRole('button', { name: 'Controls' }).click();
    await page.getByRole('navigation', { name: 'All screens' }).getByRole('link', { name: link }).click();
    if (heading) await page.getByRole('heading', { level: 1, name: heading }).waitFor();
    else await page.waitForFunction(() => location.pathname === '/results' && !!document.querySelector('h1'));
    opened.push(link);
  }
  await shot('09-about');
  return opened.join(', ');
});

await step('the app can reach nothing outside itself', async () => {
  const answer = await page.evaluate(() => fetch('https://example.com/').then(() => 'fetched', (e) => String(e)));
  expectThat(answer.includes('does not go online'), `a fetch to the internet answered: ${answer}`);
  // And Android itself would refuse: an image from the internet does not load, because the app holds no internet permission.
  const image = await page.evaluate(
    () =>
      new Promise((done) => {
        const img = new Image();
        img.onload = () => done('loaded');
        img.onerror = () => done('refused');
        setTimeout(() => done('no answer'), 8000);
        img.src = `https://www.gstatic.com/webp/gallery/1.jpg?${Date.now()}`;
      }),
  );
  expectThat(image !== 'loaded', 'an image from the internet loaded inside the app');
  return `fetch refused by the app; an outside image: ${image}`;
});

await step('Start over wipes it and rebuilds the example evening', async () => {
  await page.goto('https://localhost/tonight');
  await page.locator('h1').first().waitFor();
  await page.getByRole('button', { name: 'Controls' }).click();
  await page.getByRole('button', { name: 'Start over' }).click();
  await page.waitForFunction(() => document.querySelector('[data-testid="sim-time"]')?.textContent === 'Thu 9:00 PM, Mumbai');
  expectThat((await page.locator('[data-job="Registrar"]').count()) === 0, 'the job is still there');
});

if (process.argv.includes('--uninstall')) {
  await step('remove the app from the device', async () => {
    sh(`am force-stop ${APP}`);
    const out = adb('uninstall', APP);
    expectThat(/Success/.test(out.stdout), `adb uninstall said: ${out.stdout.trim()}`);
  });
}

facts.passed = true;
facts.seconds = Math.round((Date.now() - started) / 1000);
fs.writeFileSync(path.join(root, 'report', 'apk-run.json'), JSON.stringify(facts, null, 2) + '\n');
console.log(`\nAll ${facts.steps.length} steps passed on ${facts.device.model}, Android ${facts.device.android}, in ${facts.seconds} s. Saved to report/apk-run.json.`);
await device.close();
process.exit(0);
