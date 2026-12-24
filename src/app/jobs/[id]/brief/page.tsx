import { notFound, redirect } from 'next/navigation';
import { BackHeader, Screen } from '@/components/Screen';
import { app } from '@/server/app';
import { briefView } from '@/server/views';
import { BriefForm } from './BriefForm';

export const metadata = { title: 'Night brief' };

// Screen 4: Night brief. The limits the student approves before bed, and the first message.
export default async function BriefPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = await briefView(await app(), id);
  if (!v) notFound();
  if (v.job.status !== 'planned') redirect(`/jobs/${v.job.id}`);
  return (
    <Screen tone="night" minHeight={900} name="brief">
      <BackHeader href={`/jobs/${v.job.id}/plan`} title="Your limits for tonight" />
      <p style={{ margin: '6px 16px 0', fontSize: 16, lineHeight: 1.45, color: '#C6D8D8' }}>I can reply on my own inside these. Anything else waits for you.</p>
      <BriefForm view={v} />
    </Screen>
  );
}
