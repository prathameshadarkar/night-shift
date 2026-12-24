import Link from 'next/link';
import { Screen } from '@/components/Screen';
import { app } from '@/server/app';
import { morningView } from '@/server/views';
import { BringBack, DecideLater, TonightSuggestion } from './MorningButtons';

export const metadata = { title: 'Morning report' };

const h2 = { margin: 0, fontSize: 20, lineHeight: 1.2, fontWeight: 700, letterSpacing: '-0.01em' } as const;

// Screen 7: Morning report. What needs the student first, then what was settled, then one suggestion.
export default async function Morning() {
  const v = await morningView(await app());
  return (
    <Screen tone="day" minHeight={1010} name="morning">
      <div style={{ position: 'relative', flex: 'none', width: '100%' }}>
        <img src="/art/morning.svg" alt="Sunrise behind a cable bridge in Mumbai" width={390} height={236} style={{ display: 'block', width: '100%', height: 'auto' }} />
        <div style={{ position: 'absolute', left: 20, top: '10%', width: '59%' }}>
          <div style={{ fontSize: 15, fontWeight: 600 }}>{v.when}</div>
          <h1 style={{ margin: '2px 0 0', fontSize: 34, lineHeight: 1.05, fontWeight: 700, letterSpacing: '-0.03em' }}>{v.heading}</h1>
        </div>
      </div>

      <div style={{ padding: '20px 20px 0', display: 'flex', flexDirection: 'column', gap: 24 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {v.top ? (
            <>
              <p style={{ margin: 0, fontSize: 18, lineHeight: 1.4 }}>
                <strong>{v.top.title}</strong> {v.top.detail}
              </p>
              {v.top.onLink ? (
                // A job on a shared link has no email to reply to. Its own screen shows who answered and what she can do.
                <>
                  <Link href={`/jobs/${v.top.jobId}/shortlist`} className="btn btn-ink">
                    See who answered
                  </Link>
                  <DecideLater itemId={v.top.id} />
                </>
              ) : (
                <>
                  {v.top.suggestion ? (
                    <Link href={`/jobs/${v.top.jobId}/conversation?reply=1&item=${v.top.id}&draft=1`} className="btn btn-ink">
                      {v.top.suggestion.label}
                    </Link>
                  ) : (
                    <Link href={`/jobs/${v.top.jobId}/conversation`} className="btn btn-ink">
                      Read the conversation
                    </Link>
                  )}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
                    <Link href={`/jobs/${v.top.jobId}/conversation?reply=1&item=${v.top.id}`} className="btn btn-ghost-day" style={{ minHeight: 48 }}>
                      Reply myself
                    </Link>
                    <DecideLater itemId={v.top.id} />
                  </div>
                </>
              )}
            </>
          ) : (
            <p style={{ margin: 0, fontSize: 18, lineHeight: 1.4 }}>
              <strong>Nothing is waiting for you.</strong> {v.later.length > 0 ? 'You put the rest aside for later.' : 'Everything overnight stayed inside your limits.'}
            </p>
          )}
          {v.more.length > 0 ? (
            <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 6, fontSize: 15, lineHeight: 1.4 }}>
              {v.more.map((m) => (
                <li key={m.id}>
                  <Link href={m.onLink ? `/jobs/${m.jobId}/shortlist` : `/jobs/${m.jobId}/conversation`}>Also waiting: {m.title}</Link>
                </li>
              ))}
            </ul>
          ) : null}
          {v.later.map((l) => (
            <BringBack key={l.id} itemId={l.id} title={l.title} />
          ))}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <h2 style={h2}>Settled while you slept</h2>
          {v.settled.length === 0 ? <p style={{ margin: 0, fontSize: 15, lineHeight: 1.4, color: '#4C6569' }}>Nothing was settled overnight.</p> : null}
          {v.settled.map((s) => (
            <Link key={s.id} href={s.href} style={{ display: 'flex', gap: 14, alignItems: 'center', textDecoration: 'none' }}>
              <img src={`/art/${s.tile}.svg`} alt="" width={72} height={58} style={{ display: 'block', width: 72, height: 58, objectFit: 'cover', borderRadius: 12, flex: 'none' }} />
              <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span style={{ fontSize: 17, fontWeight: 700 }}>{s.title}</span>
                <span style={{ fontSize: 15, lineHeight: 1.38, color: '#4C6569' }}>{s.detail}</span>
              </span>
            </Link>
          ))}
          {v.flags.map((f) => (
            <Link key={f.id} href={f.href} style={{ display: 'flex', gap: 14, alignItems: 'center', textDecoration: 'none' }}>
              <img src={`/art/${f.tile}.svg`} alt="" width={72} height={58} style={{ display: 'block', width: 72, height: 58, objectFit: 'cover', borderRadius: 12, flex: 'none' }} />
              <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span style={{ fontSize: 17, fontWeight: 700 }}>{f.title}: flagged</span>
                <span style={{ fontSize: 15, lineHeight: 1.38, color: '#4C6569' }}>{f.detail}</span>
              </span>
            </Link>
          ))}
        </div>
      </div>

      <div style={{ margin: '24px 12px 12px', background: '#BFE6F2', borderRadius: 22, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <img src="/art/moon-wave.svg" alt="The moon assistant waving" width={84} height={91} style={{ display: 'block', width: 84, height: 91, flex: 'none' }} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <h2 style={h2}>What I&apos;d do tonight</h2>
            <div style={{ fontSize: 16, lineHeight: 1.4 }}>{v.tonight ? `${v.tonight.title}. ${v.tonight.why}` : 'Nothing. I have no suggestion for tonight, so I will stay quiet.'}</div>
          </div>
        </div>
        {v.tonight ? <TonightSuggestion kind={v.tonight.kind} checkin={v.tonight.checkin} reminded={v.tonight.reminded} /> : null}
      </div>
    </Screen>
  );
}
