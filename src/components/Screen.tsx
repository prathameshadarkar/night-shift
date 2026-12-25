// The frame every app screen sits in: the simulation bar, then the designed
// screen at phone width. On a laptop the screen is centred with the bar beside it.
import type { CSSProperties, ReactNode } from 'react';
import Link from 'next/link';
import { formatTime, formatWeekdayShort } from '@/core/time';
import { app } from '@/server/app';
import { BottomBar } from './BottomBar';
import { SimBar } from './SimBar';

export async function Screen({ tone, minHeight, name, children }: { tone: 'night' | 'day' | 'sky'; minHeight: number; name: string; children: ReactNode }) {
  const a = await app();
  const when = `${formatWeekdayShort(a.now, a.student.home_tz)} ${formatTime(a.now, a.student.home_tz)}, ${a.student.home_city}`;
  return (
    <div className="shell">
      <SimBar when={when} standIn={a.standIn} />
      <main className={`screen tone-${tone}`} style={{ minHeight }} data-screen={name}>
        {children}
        <BottomBar name={name} />
      </main>
    </div>
  );
}

const backStyle: CSSProperties = { width: 44, height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'inherit', flex: 'none' };

export function BackHeader({ href, title }: { href: string; title: string }) {
  return (
    <div style={{ flex: 'none', display: 'flex', alignItems: 'center', gap: 4, padding: '12px 16px 0 6px' }}>
      <Link href={href} aria-label="Back" style={backStyle}>
        <svg aria-hidden="true" width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14 4l-7 7 7 7" />
        </svg>
      </Link>
      <h1 style={{ margin: 0, fontSize: 26, lineHeight: 1.1, fontWeight: 700, letterSpacing: '-0.02em' }}>{title}</h1>
    </div>
  );
}

/** The two-zone strip at the top of the handoff and check-in screens. */
export function ZoneStrip({ their, home }: { their: { time: string; day: string; city: string; open: boolean | null }; home: { time: string; day: string; city: string } }) {
  return (
    <div style={{ flex: 'none', display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', fontSize: 14, lineHeight: 1.3 }}>
      <div style={{ background: '#BFE6F2', color: '#0F2A30', padding: '12px 16px' }}>
        <div style={{ fontWeight: 700 }}>
          {their.time} {their.day}
        </div>
        <div>
          {their.city}
          {their.open === null ? '' : their.open ? ', open' : ', closed'}
        </div>
      </div>
      <div style={{ background: '#193A41', color: '#F2F7F5', padding: '12px 16px' }}>
        <div style={{ fontWeight: 700 }}>
          {home.time} {home.day}
        </div>
        <div style={{ color: '#C6D8D8' }}>{home.city}</div>
      </div>
    </div>
  );
}
