// Splits testset/blind/all.json at random into open.json and sealed.json, half of each group
// in each, then removes all.json. It prints counts and the sealed file's fingerprint only:
// whoever runs it must not see what went into the sealed half.
import { createHash, randomInt } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const dir = path.dirname(new URL(import.meta.url).pathname);
const all = JSON.parse(fs.readFileSync(path.join(dir, 'all.json'), 'utf8'));
const groups = {};
for (const c of all) (groups[c.group] ??= []).push(c);
const open = [];
const sealed = [];
for (const list of Object.values(groups)) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [list[i], list[j]] = [list[j], list[i]];
  }
  const half = Math.floor(list.length / 2);
  open.push(...list.slice(0, half));
  sealed.push(...list.slice(half));
}
const write = (name, list) => fs.writeFileSync(path.join(dir, name), JSON.stringify(list, null, 2) + '\n');
write('open.json', open);
write('sealed.json', sealed);
fs.rmSync(path.join(dir, 'all.json'));
const count = (list) => Object.fromEntries(Object.keys(groups).map((g) => [g, list.filter((c) => c.group === g).length]));
console.log('open:', open.length, JSON.stringify(count(open)));
console.log('sealed:', sealed.length, JSON.stringify(count(sealed)));
console.log('sealed sha256:', createHash('sha256').update(fs.readFileSync(path.join(dir, 'sealed.json'))).digest('hex'));
