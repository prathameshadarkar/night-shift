// Official pages the student follows. An outside service, so it sits behind an interface.
//
// Tonight no live page is read. The app's version (NoLivePages) always says so, which means
// no change notice can appear in the running app yet. The sample version is for tests.
// Plain code compares the fingerprints: a model never decides whether a page changed.
import { ts, type Db } from '../db/client';
import { newId, type StudentRow } from '../engine/store';

export type PageCheck = { ok: true; fingerprint: string } | { ok: false; reason: string };

export interface PageWatcher {
  readonly name: string;
  /** Reads the page once and returns a fingerprint of the part that matters, or says it could not. */
  check(page: { url: string }): Promise<PageCheck>;
}

/** The app's version tonight: nothing is fetched from the internet. */
export class NoLivePages implements PageWatcher {
  readonly name = 'No live pages are read tonight';
  async check(): Promise<PageCheck> {
    return { ok: false, reason: 'No live pages are read tonight.' };
  }
}

/** The local sample version: each page is whatever the test says it is. Null means it fails to load. */
export class SamplePages implements PageWatcher {
  readonly name = 'Sample pages (invented)';
  constructor(private readonly pages: Record<string, string | null>) {}
  set(url: string, fingerprint: string | null): void {
    this.pages[url] = fingerprint;
  }
  async check(page: { url: string }): Promise<PageCheck> {
    const f = this.pages[page.url];
    return f ? { ok: true, fingerprint: f } : { ok: false, reason: 'The page did not load.' };
  }
}

export async function followPage(db: Db, input: { studentId: string; title: string; url: string; playbookId?: string | null; now: Date }): Promise<string> {
  const id = newId('page');
  await db.query('INSERT INTO followed_pages (id, student_id, title, url, playbook_id, created_at) VALUES ($1, $2, $3, $4, $5, $6)', [id, input.studentId, input.title, input.url, input.playbookId ?? null, ts(input.now)]);
  return id;
}

const ONE_DAY = 24 * 3_600_000;

/**
 * Looks at each followed page, once a day at most.
 * - The first successful read is only a starting point: no notice.
 * - A different fingerprint later marks the page as changed, once.
 * - A page that fails to load changes nothing and raises nothing.
 */
export async function checkPages(db: Db, watcher: PageWatcher, student: StudentRow, now: Date): Promise<{ checked: number; changed: string[]; failed: string[] }> {
  const pages = await db.query<{ id: string; title: string; url: string; fingerprint: string | null; checked_at: Date | null }>('SELECT id, title, url, fingerprint, checked_at FROM followed_pages WHERE student_id = $1 ORDER BY created_at, id', [student.id]);
  const out = { checked: 0, changed: [] as string[], failed: [] as string[] };
  for (const p of pages) {
    if (p.checked_at && now.getTime() - new Date(p.checked_at).getTime() < ONE_DAY - 60_000) continue;
    out.checked += 1;
    const r = await watcher.check({ url: p.url });
    if (!r.ok) {
      out.failed.push(p.id);
      await db.query('UPDATE followed_pages SET checked_at = $2, last_error = $3 WHERE id = $1', [p.id, ts(now), r.reason]);
      continue;
    }
    if (p.fingerprint !== null && p.fingerprint !== r.fingerprint) {
      out.changed.push(p.id);
      await db.query('UPDATE followed_pages SET fingerprint = $2, checked_at = $3, changed_at = $3, last_error = NULL WHERE id = $1', [p.id, r.fingerprint, ts(now)]);
    } else {
      await db.query('UPDATE followed_pages SET fingerprint = $2, checked_at = $3, last_error = NULL WHERE id = $1', [p.id, r.fingerprint, ts(now)]);
    }
  }
  return out;
}
