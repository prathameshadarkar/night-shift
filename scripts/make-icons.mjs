// Draws the home-screen icons from the design's own artwork (public/art/moon-wave.svg).
// Run with: npm run icons. The PNG files it writes into public/icons are committed, so
// nobody needs to run this unless the artwork or the colours change.
//
// Why PNG files at all: Android asks for 192 and 512 pixel PNG icons before it offers
// "Install app", and an iPhone uses a 180 pixel PNG for "Add to Home Screen".
import fs from 'node:fs';
import path from 'node:path';
import { root, toolEnv } from './env.mjs';

// The browser that draws the icons lives in this project's own cache folder.
Object.assign(process.env, toolEnv());
const { chromium } = await import('@playwright/test');

const SKY = '#BFE6F2'; // the design's sky blue, so the dark parts of the drawing stay visible
const art = fs.readFileSync(path.join(root, 'public', 'art', 'moon-wave.svg'), 'utf8');
const out = path.join(root, 'public', 'icons');
fs.mkdirSync(out, { recursive: true });

/**
 * size: pixels. fill: how much of the square the drawing takes up.
 * A "maskable" icon may be cut to a circle or a rounded square by the phone, so its drawing
 * stays inside the middle 80 percent. An iPhone icon has no see-through corners: iOS paints
 * them black, so every icon here is a full square of colour.
 */
const ICONS = [
  { file: 'icon-192.png', size: 192, fill: 0.78 },
  { file: 'icon-512.png', size: 512, fill: 0.78 },
  { file: 'icon-maskable-512.png', size: 512, fill: 0.56 },
  { file: 'apple-touch-icon.png', size: 180, fill: 0.74 },
];

const browser = await chromium.launch({ channel: 'chromium', args: ['--disable-gpu'] });
for (const icon of ICONS) {
  const page = await browser.newPage({ viewport: { width: icon.size, height: icon.size }, deviceScaleFactor: 1 });
  const height = Math.round(icon.size * icon.fill);
  await page.setContent(
    `<!doctype html><html><body style="margin:0;width:${icon.size}px;height:${icon.size}px;background:${SKY};display:flex;align-items:center;justify-content:center;overflow:hidden">
      <div style="height:${height}px;display:flex">${art.replace('<svg ', `<svg style="height:${height}px;width:auto;display:block" `)}</div>
    </body></html>`,
  );
  await page.waitForTimeout(100);
  await page.screenshot({ path: path.join(out, icon.file), clip: { x: 0, y: 0, width: icon.size, height: icon.size }, omitBackground: false });
  await page.close();
  console.log('wrote', path.join('public', 'icons', icon.file), `${icon.size}x${icon.size}`);
}
await browser.close();
