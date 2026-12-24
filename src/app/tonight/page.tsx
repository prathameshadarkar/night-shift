import Link from 'next/link';
import { Screen } from '@/components/Screen';
import { app } from '@/server/app';
import { tonightView } from '@/server/views';
import { TonightButtons } from './TonightButtons';

export const metadata = { title: 'Tonight' };

// Screen 1: Tonight (live status). Every line comes from the jobs and the decision log.
export default async function Tonight() {
  const v = await tonightView(await app());
  return (
    <Screen tone="night" minHeight={984} name="tonight">
      <div style={{ position: 'relative', flex: 'none', width: '100%' }}>
        <img
          src="/art/hero.svg"
          alt="A sunny afternoon over New York above a bedroom in Mumbai, where a student sleeps while a small moon assistant holds a letter"
          width={390}
          height={452}
          style={{ display: 'block', width: '100%', height: 'auto' }}
        />
        <div style={{ position: 'absolute', left: 22, top: '5.3%', color: '#0F2A30' }}>
          <div style={{ fontSize: 15, fontWeight: 600 }}>
            {v.zones.their.city}, {v.zones.their.day}
          </div>
          <div style={{ fontSize: 46, lineHeight: 1.08, fontWeight: 700, letterSpacing: '-0.03em' }}>{v.zones.their.time}</div>
        </div>
        <div style={{ position: 'absolute', left: 22, top: '54%' }}>
          <div style={{ fontSize: 15, fontWeight: 600 }}>
            {v.zones.home.city}, {v.zones.home.day}
          </div>
          <div style={{ fontSize: 34, lineHeight: 1.1, fontWeight: 700, letterSpacing: '-0.02em' }}>{v.zones.home.time}</div>
        </div>
      </div>

      <div style={{ padding: '18px 16px 0', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ padding: '0 6px 2px', display: 'flex', flexDirection: 'column', gap: 3 }}>
          <h1 style={{ margin: 0, fontSize: 22, lineHeight: 1.2, fontWeight: 700, letterSpacing: '-0.01em' }}>{v.heading}</h1>
          <div style={{ fontSize: 15, lineHeight: 1.4, color: '#C6D8D8' }}>{v.sub}</div>
        </div>
        {v.cards.map((c) => (
          <Link
            key={c.id}
            href={c.href}
            data-job={c.title}
            style={{ display: 'flex', gap: 14, alignItems: 'flex-start', padding: 12, borderRadius: 18, background: c.needsYou ? '#FF9B7D' : '#193A41', color: c.needsYou ? '#0F2A30' : '#F2F7F5', textDecoration: 'none' }}
          >
            <img src={`/art/${c.tile}.svg`} alt="" width={76} height={62} style={{ display: 'block', width: 76, height: 62, objectFit: 'cover', borderRadius: 12, flex: 'none' }} />
            <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
                <span style={{ fontSize: 17, fontWeight: 700 }}>{c.title}</span>
                <span style={{ fontSize: 14, fontWeight: 600, color: c.needsYou ? '#0F2A30' : '#BFE6F2', whiteSpace: 'nowrap' }}>{c.status}</span>
              </span>
              <span style={{ fontSize: 15, lineHeight: 1.38, color: c.needsYou ? '#0F2A30' : '#C6D8D8' }}>{c.summary}</span>
              {c.progress && c.progress.total > 0 ? (
                <span
                  role="img"
                  aria-label={`${c.progress.done} of ${c.progress.total} done`}
                  style={{ display: 'block', height: 6, borderRadius: 3, background: '#0F2A30', marginTop: 4, overflow: 'hidden' }}
                >
                  <span style={{ display: 'block', width: `${Math.round((c.progress.done / c.progress.total) * 100)}%`, height: 6, background: '#BFE6F2' }} />
                </span>
              ) : null}
            </span>
          </Link>
        ))}
      </div>

      <TonightButtons stopped={v.stopped} anything={v.cards.length > 0} />
    </Screen>
  );
}
