// Change notices for official pages the student follows: "This page changed. Read it here."
// The notice only says that a page changed. It never says what the change means.
//
// Tonight there is the interface and a local sample version. No page is read.
import { ts, type Db } from '../db/client';
import { newId } from '../engine/store';
import { CHECKED_LINKS } from './data';

export type FollowedPage = { id: string; title: string; url: string };

export type PageCheck = { ok: true; changed: boolean } | { ok: false; reason: string };

export interface PageWatcher {
  readonly name: string;
  /** True when checking goes out to a real website. */
  readonly live: boolean;
  /** Has this page changed since it was last looked at? */
  check(page: FollowedPage): Promise<PageCheck>;
}

/** The one page followed in the example. Its address is one an automated check reached. */
export const FOLLOWED_PAGES: FollowedPage[] = [{ id: 'study-in-the-states', title: 'Study in the States, for students (DHS)', url: CHECKED_LINKS[0] }];

/** The sample version: says the followed page changed in the fourth example month, and at no other time. */
export class SamplePageWatcher implements PageWatcher {
  readonly name = 'Example page watcher';
  readonly live = false;
  constructor(private readonly month: number) {}
  async check(page: FollowedPage): Promise<PageCheck> {
    return { ok: true, changed: page.id === 'study-in-the-states' && this.month === 3 };
  }
}

export function pageNoticeText(example: boolean): string {
  return example ? 'This page changed (example). Read it here.' : 'This page changed. Read it here.';
}

/** Checks every followed page and records one notice for each that changed. A page that can't be checked records nothing. */
export async function checkPages(db: Db, studentId: string, watcher: PageWatcher, now: Date): Promise<FollowedPage[]> {
  const changed: FollowedPage[] = [];
  for (const page of FOLLOWED_PAGES) {
    const result = await watcher.check(page).catch(() => ({ ok: false as const, reason: 'The page could not be checked.' }));
    if (!result.ok || !result.changed) continue;
    await db.query("INSERT INTO visa_notices (id, student_id, kind, detail, created_at) VALUES ($1, $2, 'page_changed', $3, $4)", [newId('vn'), studentId, page.id, ts(now)]);
    changed.push(page);
  }
  return changed;
}
