// Loads every playbook file from /playbooks. Adding a playbook means adding a file there.
import fs from 'node:fs';
import path from 'node:path';
import { validatePlaybook, type Playbook } from '@/core/playbooks/schema';

let cache: Map<string, Playbook> | null = null;

export function playbookDir(): string {
  return path.join(/* turbopackIgnore: true */ process.cwd(), 'playbooks');
}

export function loadPlaybooks(dir: string = playbookDir()): Map<string, Playbook> {
  const out = new Map<string, Playbook>();
  const files = fs
    .readdirSync(/* turbopackIgnore: true */ dir)
    .filter((f) => f.endsWith('.json'))
    .sort();
  for (const file of files) {
    const raw = JSON.parse(fs.readFileSync(/* turbopackIgnore: true */ path.join(dir, file), 'utf8')) as unknown;
    const p = validatePlaybook(raw, file);
    if (out.has(p.id)) throw new Error(`Two playbooks share the id "${p.id}".`);
    out.set(p.id, p);
  }
  return out;
}

function all(): Map<string, Playbook> {
  if (!cache) cache = loadPlaybooks();
  return cache;
}

export function getPlaybook(id: string): Playbook {
  const p = all().get(id);
  if (!p) throw new Error(`There is no playbook called "${id}".`);
  return p;
}

export function listPlaybooks(): Playbook[] {
  return [...all().values()];
}

/** The order the eight tiles appear in on the handoff screen. Playbooks not listed come after, by name. */
const TILE_ORDER = ['university-office', 'bank', 'roommates', 'phone', 'utilities', 'teaching-job', 'insurance', 'arrival'];

export function playbooksInTileOrder(): Playbook[] {
  const rank = (p: Playbook) => {
    const i = TILE_ORDER.indexOf(p.id);
    return i === -1 ? TILE_ORDER.length : i;
  };
  return listPlaybooks().sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}
