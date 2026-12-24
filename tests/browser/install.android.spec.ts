// Android only: Chrome's own verdict on whether this app can be installed.
// It runs on Chrome's engine with an Android phone's screen. It is not a real phone.
import { expect, test } from '@playwright/test';

test("Chrome finds nothing that would stop it offering \"Install app\"", async ({ page }) => {
  const chrome = await page.context().newCDPSession(page);
  await page.goto('/check-in');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  // Chrome reads and parses the manifest itself.
  const manifest = (await chrome.send('Page.getAppManifest')) as { url: string; errors: { message: string }[]; data?: string };
  expect(manifest.url).toMatch(/\/manifest\.webmanifest$/);
  expect(manifest.errors.map((e) => e.message)).toEqual([]);
  expect(JSON.parse(manifest.data ?? '{}').name).toBe('Night Shift');

  // And lists every reason it would refuse to install. The test browser always opens a private window, and Chrome
  // never installs from one, so that single reason is expected here. Any other reason is about the app, and fails.
  const verdict = (await chrome.send('Page.getInstallabilityErrors')) as { installabilityErrors: { errorId: string }[] };
  const reasons = verdict.installabilityErrors.map((e) => e.errorId);
  expect(reasons.filter((r) => r !== 'in-incognito')).toEqual([]);
  // The check really ran: it is the private window it complains about, not silence.
  expect(reasons).toEqual(['in-incognito']);
});

test('the Android profile really is a touch phone, so the tests above mean what they say', async ({ page }) => {
  await page.goto('/install');
  const seen = await page.evaluate(() => ({ touch: 'ontouchstart' in window, coarse: matchMedia('(pointer: coarse)').matches, width: innerWidth, agent: navigator.userAgent }));
  expect(seen.touch).toBe(true);
  expect(seen.coarse).toBe(true);
  expect(seen.width).toBeLessThan(450);
  expect(seen.agent).toContain('Android');
});
