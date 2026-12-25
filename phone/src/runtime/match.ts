// Matching an address to a screen file. "src/app/jobs/[id]/plan/page.tsx" answers "/jobs/abc/plan".

/** "…/src/app/jobs/[id]/plan/page.tsx" becomes ["jobs", "[id]", "plan"]. */
export function segmentsOf(file: string, leaf: string): string[] {
  const from = file.indexOf('/src/app/') + '/src/app/'.length;
  const inner = file.slice(from);
  return (inner === leaf ? '' : inner.slice(0, -(leaf.length + 1))).split('/').filter(Boolean);
}

/** The blanks an address fills in, or null when it is not this screen's address. */
export function matchSegments(pattern: string[], pathname: string): Record<string, string> | null {
  const parts = pathname.split('/').filter(Boolean);
  if (parts.length !== pattern.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < pattern.length; i++) {
    const p = pattern[i];
    if (p.startsWith('[') && p.endsWith(']')) params[p.slice(1, -1)] = decodeURIComponent(parts[i]);
    else if (p !== parts[i]) return null;
  }
  return params;
}

/** A fixed word wins over a blank to fill in: "/friends/new" is its own screen, not the friend called "new". */
export function mostSpecificFirst<T extends { pattern: string[] }>(routes: T[]): T[] {
  const blanks = (r: T) => r.pattern.filter((p) => p.startsWith('[')).length;
  return [...routes].sort((a, b) => blanks(a) - blanks(b));
}
