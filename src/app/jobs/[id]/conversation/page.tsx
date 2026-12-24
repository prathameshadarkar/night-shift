import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { BackHeader, Screen } from '@/components/Screen';
import { app } from '@/server/app';
import { conversationView } from '@/server/views';
import { ReplyBox } from './ReplyBox';

export const metadata = { title: 'Conversation' };

// Screen 6: Conversation with decision log. Messages, and between them why the agent acted as it did.
export default async function ConversationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ reply?: string; item?: string; draft?: string }> }) {
  const { id } = await params;
  const q = await searchParams;
  const v = await conversationView(await app(), id);
  if (!v) notFound();
  if (v.link) redirect(`/jobs/${v.job.id}/shortlist`);
  const item = v.open.find((i) => i.id === q.item) ?? null;
  const replying = q.reply === '1' && v.canReply;
  const draft = replying && q.draft === '1' && item?.suggestion ? item.suggestion.draft : '';
  return (
    <Screen tone="night" minHeight={930} name="conversation">
      <BackHeader href={`/jobs/${v.job.id}`} title={v.job.title} />
      <div style={{ margin: '10px 16px 0', fontSize: 14, color: '#A9C3C4' }}>{v.timesNote}</div>
      <div style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 13 }}>
        {v.entries.length === 0 ? <p style={{ fontSize: 15, lineHeight: 1.45, color: '#C6D8D8' }}>Nothing has been sent yet.</p> : null}
        {v.entries.map((e) => {
          if (e.type === 'message') {
            const mine = e.side === 'me';
            return (
              <div key={e.id} data-entry={mine ? 'sent' : 'received'} style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: 292, display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ fontSize: 13, color: '#A9C3C4', textAlign: mine ? 'right' : 'left' }}>{e.label}</div>
                <div
                  className={mine ? undefined : 'on-light'}
                  style={{
                    background: mine ? '#24505A' : e.aside ? '#D7E2E3' : '#BFE6F2',
                    color: mine ? '#F2F7F5' : '#0F2A30',
                    borderRadius: mine ? '16px 4px 16px 16px' : '4px 16px 16px 16px',
                    padding: '11px 14px',
                    fontSize: 15,
                    lineHeight: 1.42,
                    overflowWrap: 'anywhere',
                  }}
                >
                  {e.body}
                </div>
              </div>
            );
          }
          if (e.type === 'answered') {
            return (
              <div key={e.id} data-entry="why" style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 14, lineHeight: 1.4, color: '#BFE6F2' }}>
                <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none', marginTop: 2 }}>
                  <path d="M3 8.5l3.2 3L13 4.5" />
                </svg>
                <span>{e.text}</span>
              </div>
            );
          }
          return (
            <div key={e.id} data-entry="stopped" className="on-light" style={{ borderRadius: 16, background: '#FF9B7D', color: '#0F2A30', padding: '10px 14px 10px 8px', display: 'flex', gap: 8, alignItems: 'center' }}>
              <img src="/art/moon-stop.svg" alt="The moon assistant holding up a hand" width={82} height={89} style={{ display: 'block', width: 82, height: 89, flex: 'none' }} />
              <div style={{ fontSize: 15, lineHeight: 1.42 }}>
                <strong>{e.title}</strong> {e.text}
              </div>
            </div>
          );
        })}
      </div>

      {replying ? <ReplyBox jobId={v.job.id} itemId={item?.id ?? null} about={item?.title ?? null} initial={draft} /> : null}

      <div style={{ marginTop: 'auto', padding: '0 16px 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        {!replying && v.canReply && v.open.length > 0 ? (
          <Link href={`/jobs/${v.job.id}/conversation?reply=1&item=${v.open[0].id}`} style={{ alignSelf: 'flex-end', fontSize: 15, fontWeight: 600, color: '#BFE6F2', minHeight: 32, display: 'inline-flex', alignItems: 'center' }}>
            Reply myself
          </Link>
        ) : null}
        <Link href="/morning" className="btn btn-sky">
          See the morning report
        </Link>
      </div>
    </Screen>
  );
}
