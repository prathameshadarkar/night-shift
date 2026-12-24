import { notFound } from 'next/navigation';
import { BackHeader, Screen } from '@/components/Screen';
import { app } from '@/server/app';
import { planView } from '@/server/views';
import { PlanBody } from './PlanBody';

export const metadata = { title: "The agent's plan" };

// Screen 3: The agent's plan. Structured steps with branches, which the student can change before approving.
export default async function PlanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = await planView(await app(), id);
  if (!v) notFound();
  return (
    <Screen tone="night" minHeight={900} name="plan">
      <BackHeader href={v.editable ? '/handoff' : `/jobs/${v.job.id}`} title="Here's my plan" />
      <div style={{ padding: '12px 16px 0', display: 'flex', gap: 12, alignItems: 'center' }}>
        <img src="/art/moon-letter.svg" alt="The moon assistant holding a letter" width={104} height={113} style={{ display: 'block', width: 104, height: 113, flex: 'none' }} />
        <div className="on-light" style={{ background: '#FFFFFF', color: '#0F2A30', borderRadius: '18px 18px 18px 4px', padding: '13px 15px', fontSize: 16, lineHeight: 1.4 }}>
          {v.bubble} {v.hoursLine.strong ? <strong>{v.hoursLine.strong}</strong> : null}
          {v.hoursLine.rest}
        </div>
      </div>
      {v.source ? <p style={{ margin: '8px 16px 0', fontSize: 13, lineHeight: 1.4, color: '#A9C3C4' }}>Where I found it: {v.source}</p> : null}
      <PlanBody jobId={v.job.id} plan={v.plan} editable={v.editable} others={v.others} />
    </Screen>
  );
}
