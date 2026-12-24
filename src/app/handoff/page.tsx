import { BackHeader, Screen, ZoneStrip } from '@/components/Screen';
import { app } from '@/server/app';
import { handoffTiles, zones } from '@/server/views';
import { HandoffForm } from './HandoffForm';

export const metadata = { title: 'New handoff' };

// Screen 2: Handoff. The student says or types what to handle. Nothing is sent from here.
export default async function Handoff({ searchParams }: { searchParams: Promise<{ playbook?: string; goal?: string; deadline?: string }> }) {
  const q = await searchParams;
  const a = await app();
  const z = zones(a);
  const tiles = handoffTiles();
  const picked = tiles.find((t) => t.id === q.playbook && t.built)?.id ?? null;
  return (
    <Screen tone="night" minHeight={900} name="handoff">
      <ZoneStrip their={{ time: z.their.time, day: z.their.dayShort, city: z.their.city, open: z.their.open }} home={{ time: z.home.time, day: z.home.dayShort, city: z.home.city }} />
      <BackHeader href="/tonight" title="What should I handle tonight?" />
      <HandoffForm tiles={tiles} initialGoal={(q.goal ?? '').slice(0, 2000)} initialPlaybook={picked} deadlineId={q.deadline ?? null} />
    </Screen>
  );
}
