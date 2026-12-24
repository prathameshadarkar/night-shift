// iPhone only: the things "Add to Home Screen" on an iPhone depends on.
// It runs on Safari's engine (WebKit) with an iPhone's screen. It is not a real iPhone.
import { expect, test } from '@playwright/test';

test('the iPhone icon is a full square of colour, because iOS paints see-through corners black', async ({ page }) => {
  await page.goto('/install');
  const corners = await page.evaluate(async () => {
    const img = new Image();
    img.src = '/icons/apple-touch-icon.png';
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const alpha = (x: number, y: number) => ctx.getImageData(x, y, 1, 1).data[3];
    const last = img.naturalWidth - 1;
    return { size: [img.naturalWidth, img.naturalHeight], alpha: [alpha(0, 0), alpha(last, 0), alpha(0, last), alpha(last, last), alpha(90, 90)] };
  });
  expect(corners.size).toEqual([180, 180]);
  expect(corners.alpha).toEqual([255, 255, 255, 255, 255]);
});

test('the iPhone profile really is a touch phone on Safari\'s engine, so the tests above mean what they say', async ({ page, browserName }) => {
  expect(browserName).toBe('webkit');
  await page.goto('/install');
  const seen = await page.evaluate(() => ({ touch: 'ontouchstart' in window, coarse: matchMedia('(pointer: coarse)').matches, width: innerWidth, agent: navigator.userAgent }));
  expect(seen.touch).toBe(true);
  expect(seen.coarse).toBe(true);
  expect(seen.width).toBe(390);
  expect(seen.agent).toContain('iPhone');
});

test('with no browser bars, every screen still has a way out: the Back arrow or the list of all screens', async ({ page }) => {
  for (const path of ['/check-in', '/tonight', '/morning', '/handoff', '/deadlines', '/banks', '/phone', '/visa', '/facts', '/results', '/install']) {
    await page.goto(path);
    await expect(page.locator('h1').first()).toBeVisible();
    const back = await page.getByRole('link', { name: 'Back' }).count();
    const controls = await page.getByRole('button', { name: 'Controls' }).count();
    expect(back + controls, `${path} has neither a Back link nor the Controls menu`).toBeGreaterThan(0);
  }
  // The list of all screens opens by touch and leads somewhere.
  await page.goto('/install');
  await page.getByRole('button', { name: 'Controls' }).tap();
  await page.getByRole('navigation', { name: 'All screens' }).getByRole('link', { name: 'Tonight' }).tap();
  await expect(page).toHaveURL(/\/tonight$/);
});
