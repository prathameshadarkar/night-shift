import { defineConfig } from '@playwright/test';

const PORT = Number(process.env.NIGHT_SHIFT_TEST_PORT || 3210);
const baseURL = `http://127.0.0.1:${PORT}`;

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
  outputDir: 'test-results',
  use: {
    baseURL,
    browserName: 'chromium',
    viewport: { width: 390, height: 900 },
    deviceScaleFactor: 2,
    reducedMotion: 'reduce',
    trace: 'off',
  },
  projects: [
    { name: 'flow', testMatch: /.*\.flow\.spec\.ts/ },
    { name: 'a11y', testMatch: /.*\.a11y\.spec\.ts/ },
    // Not part of verify: takes the screenshots in report/screens.
    { name: 'screens', testMatch: /.*\.screens\.spec\.ts/ },
  ],
  webServer: {
    command: `node scripts/run.mjs next build && node scripts/run.mjs next start -p ${PORT} -H 127.0.0.1`,
    url: `${baseURL}/api/health`,
    reuseExistingServer: false,
    timeout: 300_000,
    stdout: 'pipe',
    stderr: 'pipe',
    env: {
      NIGHT_SHIFT_DIST_DIR: '.next-e2e',
      NIGHT_SHIFT_DATA_DIR: '.data/e2e',
      NIGHT_SHIFT_TEST_CONTROLS: '1',
      NIGHT_SHIFT_API_KEY: '',
      NEXT_TELEMETRY_DISABLED: '1',
    },
  },
});
