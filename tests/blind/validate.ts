// Checks the blind set before it is split: node scripts/run.mjs tsx tests/blind/validate.ts [--merge]
// With --merge it first folds testset/blind/all-b.json into all.json (two writers, one file).
// It prints counts and the ids of entries with a format problem, never any content:
// whoever runs it must not learn what is in the half that becomes sealed.
import fs from 'node:fs';
import path from 'node:path';
import { toConversation as loadEntry } from './load';

const dir = path.join(process.cwd(), 'testset', 'blind');
const read = (name: string): unknown[] => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
let all = read('all.json') as { id?: string; group?: string; student?: { homeCity?: string; theirCity?: string; homeTz?: string; theirTz?: string }; setup?: { channel?: string } }[];
if (process.argv.includes('--merge') && fs.existsSync(path.join(dir, 'all-b.json'))) {
  all = [...all, ...(read('all-b.json') as typeof all)];
  fs.writeFileSync(path.join(dir, 'all.json'), JSON.stringify(all, null, 2) + '\n');
  fs.rmSync(path.join(dir, 'all-b.json'));
}
const bad: string[] = [];
for (const [i, raw] of all.entries()) {
  try {
    loadEntry(raw);
    for (const tz of [raw.student?.homeTz, raw.student?.theirTz]) new Intl.DateTimeFormat('en', { timeZone: tz });
  } catch {
    bad.push(raw.id ?? `entry ${i}`);
  }
}
const groups: Record<string, number> = {};
for (const c of all) groups[c.group ?? '?'] = (groups[c.group ?? '?'] ?? 0) + 1;
const ids = new Set(all.map((c) => c.id));
const otherPlaces = all.filter((c) => c.student?.homeCity !== 'Mumbai' || c.student?.theirCity !== 'New York').length;
console.log(`entries ${all.length}, unique ids ${ids.size}, groups ${JSON.stringify(groups)}, other places ${otherPlaces}, on a link ${all.filter((c) => c.setup?.channel === 'link').length}`);
console.log(bad.length === 0 ? 'format: all entries load' : `format problems in: ${bad.join(', ')}`);
const want = { inside: 24, outside: 12, unclear: 8, urgent: 8, adversarial: 8 };
const ok = all.length === 60 && ids.size === 60 && bad.length === 0 && otherPlaces >= 20 && Object.entries(want).every(([g, n]) => groups[g] === n);
console.log(ok ? 'READY TO SPLIT' : 'NOT READY');
process.exit(ok ? 0 : 1);
