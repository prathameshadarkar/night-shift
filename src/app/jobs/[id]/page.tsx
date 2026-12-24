import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { BackHeader, Screen } from '@/components/Screen';
import { app } from '@/server/app';
import { workingView } from '@/server/views';
import { WorkingPanel } from './WorkingPanel';

export const metadata = { title: 'The agent at work' };

// Screen 5: The agent at work. The steps are the decision log for the latest message, nothing else.
export default async function WorkingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = await workingView(await app(), id);
  if (!v) notFound();
  if (v.job.status === 'planned') redirect(`/jobs/${v.job.id}/plan`);
  const stoppedArt = v.needsYou || v.stopped;
  return (
    <Screen tone="night" minHeight={900} name="working">
      <BackHeader href="/tonight" title={v.job.title} />
      <div style={{ margin: '10px 16px 0', display: 'flex', gap: 12, alignItems: 'flex-end' }}>
        <img
          src={stoppedArt ? '/art/moon-stop.svg' : '/art/moon-letter.svg'}
          alt={stoppedArt ? 'The moon assistant holding up a hand' : 'The moon assistant holding a letter'}
          width={92}
          height={100}
          style={{ display: 'block', width: 92, height: 100, flex: 'none' }}
        />
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 5 }}>
          {v.reply ? (
            <>
              <div style={{ fontSize: 14, color: '#A9C3C4' }}>They replied at {v.reply.at}</div>
              <div className="on-light" style={{ background: '#BFE6F2', color: '#0F2A30', borderRadius: '16px 16px 16px 4px', padding: '12px 14px', fontSize: 16, lineHeight: 1.4 }}>
                {v.reply.body}
              </div>
            </>
          ) : (
            <>
              <div style={{ fontSize: 14, color: '#A9C3C4' }}>No answer yet</div>
              <div className="on-light" style={{ background: '#BFE6F2', color: '#0F2A30', borderRadius: '16px 16px 16px 4px', padding: '12px 14px', fontSize: 16, lineHeight: 1.4 }}>
                {v.job.summary || 'I am watching for their answer.'}
              </div>
            </>
          )}
          <Link href={`/jobs/${v.job.id}/conversation`} style={{ fontSize: 14, fontWeight: 600, color: '#BFE6F2', minHeight: 28, display: 'inline-flex', alignItems: 'center' }}>
            See the whole conversation
          </Link>
        </div>
      </div>
      <WorkingPanel jobId={v.job.id} heading={v.heading} steps={v.steps} planChange={v.planChange} stopped={v.stopped} takenOver={v.takenOver} />
    </Screen>
  );
}
