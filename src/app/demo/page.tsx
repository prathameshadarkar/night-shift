import { defaultOn, recordingFor, SCENARIOS } from '@/server/demo';
import { DemoNight } from './DemoNight';

export const metadata = {
  title: 'Demo night',
  description: 'Pick a problem, set the limits and watch an AI agent work an eight-hour night in about a minute. Invented people, no email is sent.',
};

// Screen 12: Demo night. Public, no login. Everything shown comes from a run of the
// real agent loop with simulated people (see src/server/demo/record.ts).
export default async function DemoPage() {
  const first = SCENARIOS[0];
  const initial = await recordingFor(first.id, defaultOn(first.id));
  return <DemoNight scenarios={SCENARIOS} initial={initial} />;
}
