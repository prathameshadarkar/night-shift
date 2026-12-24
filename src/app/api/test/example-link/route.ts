import { NextResponse } from 'next/server';
import { app, testControlsOn } from '@/server/app';
import { latestRoommateLink } from '@/server/links/engine';

export const dynamic = 'force-dynamic';

// Test-only: where the example night's roommate link lives, so the browser tests and
// the screenshot taker can open it. It exists only when NIGHT_SHIFT_TEST_CONTROLS=1.
export async function GET() {
  if (!testControlsOn()) return new NextResponse('Not found', { status: 404 });
  const a = await app();
  const link = await latestRoommateLink(a.db, a.student.id);
  if (!link) return NextResponse.json({ error: 'There is no example roommate link.' }, { status: 404 });
  return NextResponse.json({ path: `/l/${link.token}` });
}
