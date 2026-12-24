import { NextResponse } from 'next/server';
import { app } from '@/server/app';

export const dynamic = 'force-dynamic';

// Answers once the database is open and the example night is built.
export async function GET() {
  const a = await app();
  return NextResponse.json({ ok: true, simulatedNow: a.now.toISOString(), standIn: a.standIn });
}
