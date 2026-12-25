import { defineConfig, devices } from '@playwright/test';

// Tests for the phone app: the build that runs entirely on the phone, with no server.
// They run against the built files (phone/dist) served as plain files. Nothing answers
// from behind them: if a test passes here, the screens, the agent, the checker and the
// database all ran inside the page.
const PORT = Number(process.env.NIGHT_SHIFT_PHONE_PORT || 3240);
const baseURL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: 'tests/phone',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['json']],
  outputDir: 'test-results-phone',
  use: { baseURL, reducedMotion: 'reduce', trace: 'off' },
  projects: [
    // Chrome's engine with an Android phone's screen and touch: the engine the Android app shows its screens with.
    { name: 'android', use: { ...devices['Pixel 7'], browserName: 'chromium', channel: 'chromium', launchOptions: { args: ['--disable-gpu'] } } },
    // Safari's engine with an iPhone's: what an iPhone app would show them with, if one is built later.
    { name: 'ios', use: { ...devices['iPhone 14'], browserName: 'webkit' } },
  ],
  webServer: {
    command: `node scripts/run.mjs vite build --config phone/vite.config.ts && node scripts/run.mjs vite preview --config phone/vite.config.ts --port ${PORT}`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 300_000,
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
