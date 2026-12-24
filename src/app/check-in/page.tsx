import Link from 'next/link';
import { Screen, ZoneStrip } from '@/components/Screen';
import { app } from '@/server/app';
import { checkInView } from '@/server/views';
import { ModePicker, NotTonight, StoppedList } from './CheckInButtons';

export const metadata = { title: 'Evening check-in' };

const h2 = { margin: 0, fontSize: 18, lineHeight: 1.2, fontWeight: 700, letterSpacing: '-0.01em' } as const;
const row = { display: 'flex', gap: 14, alignItems: 'flex-start', padding: 12, borderRadius: 18, background: '#193A41' } as const;

// Screen 8: Evening check-in. One main suggestion (two at most), what can wait, and what was already handled.
export default async function CheckIn() {
  const v = await checkInView(await app());
  const z = v.zones;
  const { tonight, canWait, handled, mode, stopped } = v.ahead;
  return (
    <Screen tone="night" minHeight={1080} name="check-in">
      <ZoneStrip their={{ time: z.their.time, day: z.their.dayShort, city: z.their.city, open: z.their.open }} home={{ time: z.home.time, day: z.home.dayShort, city: z.home.city }} />
      <div style={{ padding: '16px 16px 0', display: 'flex', gap: 12, alignItems: 'center' }}>
        <img src="/art/moon-wave.svg" alt="The moon assistant waving" width={104} height={113} style={{ display: 'block', width: 104, height: 113, flex: 'none' }} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <h1 style={{ margin: 0, fontSize: 27, lineHeight: 1.12, fontWeight: 700, letterSpacing: '-0.02em' }}>{v.heading}</h1>
          <div style={{ fontSize: 15, lineHeight: 1.4, color: '#C6D8D8' }}>{v.officeLine}</div>
        </div>
      </div>

      <div style={{ padding: '20px 16px 0', display: 'flex', flexDirection: 'column', gap: 20 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h2 style={h2}>Worth doing tonight</h2>
          {tonight.length === 0 ? (
            <p style={{ fontSize: 15, lineHeight: 1.42, color: '#C6D8D8' }}>
              {mode === 'wait' ? 'You asked me to wait for you, so I have not looked ahead. Hand me something when you are ready.' : 'Nothing. I have no reason to bother you tonight.'}
            </p>
          ) : null}
          {tonight.map((s) => (
            <div key={s.id} className="on-light" data-suggestion={s.kind} style={{ background: '#FFFFFF', color: '#0F2A30', borderRadius: 20, padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start' }}>
                <img src={`/art/${s.tile}.svg`} alt="" width={92} height={76} style={{ display: 'block', width: 92, height: 76, objectFit: 'cover', borderRadius: 12, flex: 'none' }} />
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div style={{ fontSize: 18, lineHeight: 1.25, fontWeight: 700 }}>{s.title}</div>
                  <div style={{ fontSize: 15, lineHeight: 1.4, color: '#4C6569' }}>{s.why}</div>
                  {v.reminded.includes(s.kind) ? <div style={{ fontSize: 15, lineHeight: 1.4, fontWeight: 600 }}>You asked me this morning to remind you now.</div> : null}
                </div>
              </div>
              <div style={{ fontSize: 15, lineHeight: 1.42, background: '#EEF5F5', borderRadius: 12, padding: '10px 12px' }}>
                <strong>{s.ready.split(':')[0]}:</strong>
                {s.ready.slice(s.ready.indexOf(':') + 1)}
              </div>
              {s.href && s.external ? (
                <a href={s.href} target="_blank" rel="noreferrer noopener" className="btn btn-ink" style={{ minHeight: 50 }}>
                  Read it here
                </a>
              ) : s.href ? (
                <Link href={s.href} className="btn btn-ink" style={{ minHeight: 50 }}>
                  Look it over
                </Link>
              ) : null}
            </div>
          ))}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h2 style={h2}>Can wait</h2>
          {canWait.length === 0 ? <p style={{ fontSize: 15, lineHeight: 1.42, color: '#C6D8D8' }}>Nothing is waiting.</p> : null}
          {canWait.map((s, i) => (
            <div key={`${s.id}-${i}`} style={row} data-can-wait={s.kind}>
              <img src={`/art/${s.tile}.svg`} alt="" width={76} height={62} style={{ display: 'block', width: 76, height: 62, objectFit: 'cover', borderRadius: 12, flex: 'none' }} />
              <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ fontSize: 17, lineHeight: 1.25, fontWeight: 700 }}>{s.title}</div>
                <div style={{ fontSize: 15, lineHeight: 1.4, color: '#C6D8D8' }}>
                  {s.why}
                  {s.then ? ` ${s.then}` : ''}
                </div>
              </div>
            </div>
          ))}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h2 style={h2}>Already handled</h2>
          {handled.length === 0 ? <p style={{ fontSize: 15, lineHeight: 1.42, color: '#C6D8D8' }}>Nothing yet today.</p> : null}
          {handled.map((s, i) => (
            <div key={`${s.title}-${i}`} style={row}>
              <img src={`/art/${s.tile}.svg`} alt="" width={76} height={62} style={{ display: 'block', width: 76, height: 62, objectFit: 'cover', borderRadius: 12, flex: 'none' }} />
              <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ fontSize: 17, lineHeight: 1.25, fontWeight: 700 }}>{s.title}</div>
                <div style={{ fontSize: 15, lineHeight: 1.4, color: '#C6D8D8' }}>{s.note}</div>
              </div>
            </div>
          ))}
        </div>

        <ModePicker mode={mode} />
        <StoppedList stopped={stopped} />
      </div>

      <NotTonight kinds={tonight.map((s) => s.kind)} />
    </Screen>
  );
}
