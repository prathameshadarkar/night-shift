import { defineConfig, devices } from '@playwright/test';

// NIGHT_SHIFT_E2E gives a run its own port, build folder and database, so several can run side by side.
const SUFFIX = (process.env.NIGHT_SHIFT_E2E || '').replace(/[^a-z0-9]/g, '');
const OFFSETS: Record<string, number> = { link: 1, bank: 2, demo: 3, main: 4, extra: 5, b1: 6, b2: 7, b4: 8, b5: 9 };
const PORT = Number(process.env.NIGHT_SHIFT_TEST_PORT || 3210 + (OFFSETS[SUFFIX] ?? 0));
const TAG = SUFFIX ? `-${SUFFIX}` : '';
const baseURL = `http://127.0.0.1:${PORT}`;

// The full Chromium build, not the lightweight "headless shell". On this Mac the headless shell draws
// no animation frames, so every click waits for ever for the page to settle.
const CHROME = { browserName: 'chromium' as const, channel: 'chromium', launchOptions: { args: ['--disable-gpu'] } };

// The browser tests run against a production build in its own folder (.next-e2e)
// with its own throwaway database (.data/e2e), so they never touch your own data.
export default defineConfig({
  testDir: 'tests/browser',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['json']],
  outputDir: `test-results${TAG}`,
  use: {
    baseURL,
    viewport: { width: 390, height: 900 },
    deviceScaleFactor: 2,
    reducedMotion: 'reduce',
    trace: 'off',
  },
  projects: [
    { name: 'flow', testMatch: /.*\.flow\.spec\.ts/, use: CHROME },
    { name: 'a11y', testMatch: /.*\.a11y\.spec\.ts/, use: CHROME },
    // The app as a phone sees it. "android" is Chrome's engine with a Pixel's screen, touch and name;
    // "ios" is Safari's engine (WebKit) with an iPhone's. Both are stand-ins on this Mac, not real phones.
    { name: 'android', testMatch: /.*\.(mobile|android)\.spec\.ts/, use: { ...devices['Pixel 7'], ...CHROME } },
    { name: 'ios', testMatch: /.*\.(mobile|ios)\.spec\.ts/, use: { ...devices['iPhone 14'], browserName: 'webkit' } },
    // Not part of verify: takes the screenshots in report/screens.
    { name: 'screens', testMatch: /.*\.screens\.spec\.ts/, use: CHROME },
  ],
  webServer: {
    command: `node scripts/run.mjs next build && node scripts/run.mjs next start -p ${PORT} -H 127.0.0.1`,
    url: `${baseURL}/api/health`,
    reuseExistingServer: false,
    timeout: 300_000,
    stdout: 'pipe',
    stderr: 'pipe',
    env: {
      NIGHT_SHIFT_DIST_DIR: `.next-e2e${TAG}`,
      NIGHT_SHIFT_DATA_DIR: `.data/e2e${TAG}`,
      NIGHT_SHIFT_E2E: SUFFIX,
      NIGHT_SHIFT_TEST_CONTROLS: '1',
      NIGHT_SHIFT_API_KEY: '',
      NEXT_TELEMETRY_DISABLED: '1',
    },
  },
});
