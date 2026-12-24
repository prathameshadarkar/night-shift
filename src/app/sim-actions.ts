'use server';

// The simulation controls. They move the simulated clock forward, and the agent
// loop does whatever falls due on the way. Nothing here sends a real message.
import { revalidatePath } from 'next/cache';
import { advanceTo, app, nextTimeOfDay, startOver } from '@/server/app';

export async function skipAhead(kind: 'hour' | 'morning' | 'evening'): Promise<string> {
  const a = await app();
  let target: Date;
  let go = '';
  if (kind === 'hour') target = new Date(a.now.getTime() + 60 * 60_000);
  else if (kind === 'morning') {
    target = nextTimeOfDay(a.now, a.student.home_tz, a.student.wake_time);
    go = '/morning';
  } else {
    target = nextTimeOfDay(a.now, a.student.home_tz, a.student.checkin_time);
    go = '/check-in';
  }
  await advanceTo(target);
  revalidatePath('/', 'layout');
  return go;
}

export async function restartExample(): Promise<string> {
  await startOver();
  revalidatePath('/', 'layout');
  return '/';
}
