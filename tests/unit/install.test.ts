// What a phone needs before it will put the app on its home screen: the manifest and the icon files.
// The browser tests (tests/browser/install.*.spec.ts) check the same things as a phone would see them.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import manifest from '@/app/manifest';

const PUBLIC = path.join(process.cwd(), 'public');
function pngSize(file: string): { width: number; height: number } {
  const body = fs.readFileSync(path.join(PUBLIC, file));
  expect(body.subarray(1, 4).toString('latin1'), file).toBe('PNG');
  return { width: body.readUInt32BE(16), height: body.readUInt32BE(20) };
}

describe('installing on a phone: the manifest', () => {
  const m = manifest();

  it('has the name, the full-screen mode and the colours a phone asks for', () => {
    expect(m.name).toBe('Night Shift');
    expect((m.short_name ?? '').length).toBeLessThanOrEqual(12);
    expect(m.display).toBe('standalone');
    expect(m.background_color).toBe('#0F2A30');
    expect(m.theme_color).toBe('#0F2A30');
  });

  it('always opens at the front door, never at a job, a conversation or a friend link', () => {
    expect(m.start_url).toBe('/');
    expect(m.scope).toBe('/');
    expect(m.id).toBe('/');
    expect(JSON.stringify(m)).not.toMatch(/\/l\/|\/jobs\//);
  });

  it('names a 192 and a 512 pixel PNG icon and one that can be cut to a circle, and each file is the size it says', () => {
    const icons = m.icons ?? [];
    expect(icons.filter((i) => i.purpose === 'any').map((i) => i.sizes).sort()).toEqual(['192x192', '512x512']);
    expect(icons.filter((i) => i.purpose === 'maskable').map((i) => i.sizes)).toEqual(['512x512']);
    for (const icon of icons) {
      expect(icon.type).toBe('image/png');
      const [width, height] = String(icon.sizes).split('x').map(Number);
      expect(pngSize(icon.src), icon.src).toEqual({ width, height });
    }
  });

  it('has the 180 pixel icon an iPhone uses', () => {
    expect(pngSize('/icons/apple-touch-icon.png')).toEqual({ width: 180, height: 180 });
  });
});
