import { NextResponse } from 'next/server';
import { allowDemoRequest, DemoError, recordingFor, scenarioInfo } from '@/server/demo';

export const dynamic = 'force-dynamic';

// The public demo's one route: the recording of one scenario with one set of limits.
// No login. It never calls a real model, so it can't cost money.
//
// Rate limits (plain code, in memory): 60 requests a minute from one address and 600 a
// minute in all. The address comes from a header a client could fake, which is why the
// overall limit exists as well. Recordings are also kept once made, and there are only
// 18 of them, so a request is normally a lookup.
export async function GET(request: Request) {
  const client = (request.headers.get('x-forwarded-for') ?? '').split(',')[0].trim().slice(0, 64) || 'local';
  if (!allowDemoRequest(client)) {
    return NextResponse.json({ error: 'That is a lot of nights in one minute. Wait a moment and try again.' }, { status: 429, headers: { 'Retry-After': '60' } });
  }
  const url = new URL(request.url);
  try {
    const scenario = scenarioInfo(url.searchParams.get('scenario') ?? '').id;
    // No "on" at all means the example student's own limits. An empty "on" means every switch off.
    const recording = await recordingFor(scenario, url.searchParams.get('on'));
    return NextResponse.json(recording, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    if (e instanceof DemoError) return NextResponse.json({ error: e.message }, { status: 400 });
    return NextResponse.json({ error: 'The demo could not play that night. Try again.' }, { status: 500 });
  }
}
