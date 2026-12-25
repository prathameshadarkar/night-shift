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

// ---- The Android app: its launcher icon and the screen shown for a moment while it opens ----
const res = path.join(root, 'android', 'app', 'src', 'main', 'res');
if (fs.existsSync(res)) {
  const NIGHT = '#0F2A30';
  const shot = async (file, width, height, html, transparent = false) => {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
    await page.setContent(`<!doctype html><html><body style="margin:0;width:${width}px;height:${height}px;overflow:hidden;background:${transparent ? 'transparent' : 'none'}">${html}</body></html>`);
    await page.waitForTimeout(60);
    await page.screenshot({ path: path.join(res, file), clip: { x: 0, y: 0, width, height }, omitBackground: transparent });
    await page.close();
    console.log('wrote', path.join('android/app/src/main/res', file), `${width}x${height}`);
  };
  const drawing = (height) => art.replace('<svg ', `<svg style="height:${height}px;width:auto;display:block" `);
  const centred = (w, h, inner, background) => `<div style="width:${w}px;height:${h}px;background:${background};display:flex;align-items:center;justify-content:center">${inner}</div>`;
  // Launcher icons: a square one, a round one, and the drawing alone for phones that cut their own shape.
  for (const [density, size] of [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]]) {
    await shot(`mipmap-${density}/ic_launcher.png`, size, size, centred(size, size, drawing(Math.round(size * 0.78)), SKY));
    await shot(`mipmap-${density}/ic_launcher_round.png`, size, size, `<div style="width:${size}px;height:${size}px;border-radius:50%;overflow:hidden">${centred(size, size, drawing(Math.round(size * 0.66)), SKY)}</div>`, true);
    const fg = Math.round(size * 2.25); // 108dp of the 48dp icon
    await shot(`mipmap-${density}/ic_launcher_foreground.png`, fg, fg, centred(fg, fg, drawing(Math.round(fg * 0.46)), 'transparent'), true);
  }
  fs.writeFileSync(path.join(res, 'values', 'ic_launcher_background.xml'), `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${SKY}</color>\n</resources>\n`);
  // The opening screen: the night colour with the character in the middle, at every size the template asks for.
  const splashes = [['drawable', 480, 320], ['drawable-land-mdpi', 480, 320], ['drawable-land-hdpi', 800, 480], ['drawable-land-xhdpi', 1280, 720], ['drawable-land-xxhdpi', 1600, 960], ['drawable-land-xxxhdpi', 1920, 1280], ['drawable-port-mdpi', 320, 480], ['drawable-port-hdpi', 480, 800], ['drawable-port-xhdpi', 720, 1280], ['drawable-port-xxhdpi', 960, 1600], ['drawable-port-xxxhdpi', 1280, 1920]];
  for (const [dir, w, h] of splashes) await shot(`${dir}/splash.png`, w, h, centred(w, h, drawing(Math.round(Math.min(w, h) * 0.3)), NIGHT));
}

await browser.close();
