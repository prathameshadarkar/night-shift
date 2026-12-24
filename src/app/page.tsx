import { redirect } from 'next/navigation';
import { zonedParts } from '@/core/time';
import { app } from '@/server/app';

// Opens the screen that fits the student's time of day: the morning report after
// waking, the check-in in the afternoon and evening, the live status at night.
export default async function Home() {
  const a = await app();
  const hour = zonedParts(a.now, a.student.home_tz).hour;
  const wake = Number(a.student.wake_time.split(':')[0]);
  if (hour >= wake && hour < 12) redirect('/morning');
  if (hour >= 12 && hour < 22) redirect('/check-in');
  redirect('/tonight');
}
