import type { Metadata } from 'next';
import Link from 'next/link';
import { IS_PHONE_APP } from '@/components/PhoneApp';
import { Screen } from '@/components/Screen';

export const metadata: Metadata = { title: 'More' };

type Row = { href: string; title: string; note: string };

const GROUPS: { heading: string; rows: Row[] }[] = [
  {
    heading: 'Before you fly',
    rows: [
      { href: '/deadlines', title: 'Deadlines', note: 'Dates found in your emails, and what is being done about each.' },
      { href: '/banks', title: 'Banks', note: 'Compare student accounts near campus and ask one a question.' },
      { href: '/phone', title: 'Phone plans', note: 'Three ways to stay connected, worked out for your trip.' },
      { href: '/visa', title: 'Visa reminders', note: 'Reminders and a checklist. No forms, no advice.' },
    ],
  },
  {
    heading: 'People',
    rows: [
      { href: '/roommates/new', title: 'Find roommates', note: 'A link you post in a group chat. I ask everyone the same questions.' },
      { href: '/friends/new', title: 'Plan with friends', note: 'A link for your friends. I ask each of them the same questions.' },
    ],
  },
  {
    heading: 'You',
    rows: [{ href: '/facts', title: 'My facts and limits', note: 'What I know about you, and what I may share.' }],
  },
  {
    heading: 'About',
    rows: [
      { href: '/demo', title: 'Demo night', note: 'Watch a whole night play through, start to finish.' },
      { href: '/results', title: 'Test results', note: 'How the scripted stand-in did on its test conversations.' },
      { href: '/install', title: IS_PHONE_APP ? 'About this app' : 'Put it on your phone', note: IS_PHONE_APP ? 'What runs on this phone, and what does not.' : 'Add Night Shift to your home screen.' },
    ],
  },
];

// The fourth place in the bottom bar: every screen that is not Today, Tonight or Morning.
export default async function MorePage() {
  return (
    <Screen tone="night" minHeight={760} name="more">
      <h1 style={{ margin: 0, padding: '22px 20px 4px', fontSize: 30, lineHeight: 1.1, fontWeight: 700, letterSpacing: '-0.02em' }}>More</h1>
      <div style={{ padding: '10px 16px 28px', display: 'flex', flexDirection: 'column', gap: 22 }}>
        {GROUPS.map((g) => (
          <section key={g.heading} aria-label={g.heading} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <h2 style={{ margin: '0 4px', fontSize: 14, lineHeight: 1.3, fontWeight: 700, color: 'var(--night-soft)' }}>{g.heading}</h2>
            <ul style={{ listStyle: 'none', margin: 0, padding: 0, background: 'var(--night-card)', borderRadius: 18, overflow: 'hidden' }}>
              {g.rows.map((r, n) => (
                <li key={r.href} style={{ borderTop: n === 0 ? 'none' : '1px solid var(--night-line)' }}>
                  <Link href={r.href} style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 64, padding: '11px 14px 11px 16px', color: 'inherit', textDecoration: 'none' }}>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ display: 'block', fontSize: 17, lineHeight: 1.25, fontWeight: 700 }}>{r.title}</span>
                      <span style={{ display: 'block', fontSize: 14, lineHeight: 1.4, color: 'var(--night-soft)' }}>{r.note}</span>
                    </span>
                    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none', color: 'var(--night-muted)' }}>
                      <path d="M8 4l7 7-7 7" />
                    </svg>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Screen>
  );
}
