// What the engine uses from Node's "fs". On the phone there are no loose files: the few the
// app reads (its playbooks and the saved test results) are packed into the app when it is built,
// and looked up here by the same names. Nothing is ever written: the database is the only storage.
import { join } from './node-path';

const packed = new Map<string, string>();
for (const [file, text] of Object.entries(import.meta.glob('../../../playbooks/*.json', { eager: true, query: '?raw', import: 'default' }) as Record<string, string>)) packed.set(`/playbooks/${file.split('/').pop()}`, text);
for (const [file, text] of Object.entries(import.meta.glob('../../../report/*.json', { eager: true, query: '?raw', import: 'default' }) as Record<string, string>)) packed.set(`/report/${file.split('/').pop()}`, text);

function missing(p: string): Error {
  return Object.assign(new Error(`ENOENT: no such file or directory, open '${p}'`), { code: 'ENOENT' });
}

export function readFileSync(p: string, ...encoding: unknown[]): string {
  void encoding;
  const text = packed.get(join('/', p));
  if (text === undefined) throw missing(p);
  return text;
}

export function existsSync(p: string): boolean {
  const name = join('/', p);
  return packed.has(name) || [...packed.keys()].some((k) => k.startsWith(`${name}/`));
}

export function readdirSync(p: string): string[] {
  const dir = `${join('/', p)}/`;
  const names = [...packed.keys()].filter((k) => k.startsWith(dir) && !k.slice(dir.length).includes('/')).map((k) => k.slice(dir.length));
  if (names.length === 0) throw missing(p);
  return names.sort();
}

export function mkdirSync(): void {}
export function appendFileSync(): void {}
export function writeFileSync(): void {}

const fs = { readFileSync, existsSync, readdirSync, mkdirSync, appendFileSync, writeFileSync };
export default fs;
