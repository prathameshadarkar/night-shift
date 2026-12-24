// Puts each designed screen next to its design, in report/screens/compare/.
// Named so it runs after the other screenshot files. Run with: npm run screens
import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { settle } from './helpers';

const OUT = path.join(process.cwd(), 'report', 'screens');
const DESIGN = path.join(process.cwd(), 'design', 'screens');

type Shot = { file: string; design: string | null; title: string };

test('each designed screen next to its design', async ({ page }) => {
  test.setTimeout(300_000);
  const listPath = path.join(OUT, 'shots.json');
  const list = (fs.existsSync(listPath) ? JSON.parse(fs.readFileSync(listPath, 'utf8')) : []) as Shot[];
  // Demo night is captured by its own file, in the state the design shows (1:35 AM).
  if (fs.existsSync(path.join(OUT, '12-demo-night.png'))) list.push({ file: '12-demo-night', design: '12-DemoNight.png', title: 'Demo night' });
  fs.mkdirSync(path.join(OUT, 'compare'), { recursive: true });
  expect(list.length).toBeGreaterThan(0);
  for (const s of list.filter((x) => x.design)) {
    const html = `<!doctype html><html><body style="margin:0;background:#20262b;font:600 22px system-ui;color:#fff">
      <div style="display:flex;gap:24px;padding:24px;align-items:flex-start">
        <figure style="margin:0"><figcaption style="padding:0 0 12px">Design: ${s.design}</figcaption><img src="file://${path.join(DESIGN, s.design!)}" style="display:block;width:${s.file.startsWith('12') ? 900 : 390}px"></figure>
        <figure style="margin:0"><figcaption style="padding:0 0 12px">Built: ${s.title}</figcaption><img src="file://${path.join(OUT, `${s.file}.png`)}" style="display:block;width:${s.file.startsWith('12') ? 900 : 390}px"></figure>
      </div></body></html>`;
    const file = path.join(process.cwd(), 'report', 'tmp', `compare-${s.file}.html`);
    fs.writeFileSync(file, html);
    await page.setViewportSize({ width: s.file.startsWith('12') ? 1880 : 860, height: 800 });
    await settle(page);
    await page.goto(`file://${file}`);
    await page.waitForLoadState('load');
    await page.screenshot({ path: path.join(OUT, 'compare', `${s.file}.png`), fullPage: true });
  }
});
