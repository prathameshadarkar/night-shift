import { NextResponse } from 'next/server';
import { advanceTo, app, startOver, testControlsOn } from '@/server/app';

export const dynamic = 'force-dynamic';

// Test-only controls for the browser tests: rebuild the example night, or move the
// simulated clock to an exact moment. They exist only when NIGHT_SHIFT_TEST_CONTROLS=1.
export async function POST(request: Request, { params }: { params: Promise<{ action: string }> }) {
  if (!testControlsOn()) return new NextResponse('Not found', { status: 404 });
  const { action } = await params;
  if (action === 'reset') {
    await startOver();
  } else if (action === 'advance') {
    const body = (await request.json().catch(() => null)) as { to?: string } | null;
    const to = body?.to ? new Date(body.to) : null;
    if (!to || Number.isNaN(to.getTime())) return NextResponse.json({ error: 'Send {"to": "<ISO time>"}' }, { status: 400 });
    await advanceTo(to);
  } else {
    return new NextResponse('Not found', { status: 404 });
  }
  const a = await app();
  return NextResponse.json({ ok: true, simulatedNow: a.now.toISOString() });
}
