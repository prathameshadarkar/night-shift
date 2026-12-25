// What the engine uses from Node's "path". Paths here are only names for bundled files,
// plus one special case: the database lives at an "idb://" address, which is passed through as it is.

function normalize(p: string): string {
  const out: string[] = [];
  for (const part of p.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return (p.startsWith('/') ? '/' : '') + out.join('/');
}

export function join(...parts: string[]): string {
  return normalize(parts.filter((p) => p !== '').join('/'));
}

export function resolve(...parts: string[]): string {
  const special = [...parts].reverse().find((p) => /^[a-z]+:\/\//.test(p));
  if (special) return special;
  let out = '';
  for (const part of parts) out = part.startsWith('/') ? part : `${out}/${part}`;
  return normalize(out.startsWith('/') ? out : `/${out}`);
}

export function dirname(p: string): string {
  const n = normalize(p);
  const at = n.lastIndexOf('/');
  return at <= 0 ? (n.startsWith('/') ? '/' : '.') : n.slice(0, at);
}

export function basename(p: string, ext?: string): string {
  const name = normalize(p).split('/').pop() ?? '';
  return ext && name.endsWith(ext) ? name.slice(0, -ext.length) : name;
}

export function extname(p: string): string {
  const name = basename(p);
  const at = name.lastIndexOf('.');
  return at <= 0 ? '' : name.slice(at);
}

export const sep = '/';
const path = { join, resolve, dirname, basename, extname, sep };
export default path;
