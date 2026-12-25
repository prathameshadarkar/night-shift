'use client';

// The simulation bar. It sits outside the designed screen on every app page and
// says plainly that the people and messages are invented and nothing is sent.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { restartExample, skipAhead } from '@/app/sim-actions';

export function SimBar({ when, standIn }: { when: string; standIn: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, start] = useTransition();

  const run = (action: () => Promise<string>) =>
    start(async () => {
      const go = await action();
      if (go) router.push(go);
      router.refresh();
    });

  return (
    <aside className="simbar" aria-label="Simulation">
      <div className="simbar-row">
        <span>
          <strong>Simulation.</strong> <span data-testid="sim-time">{when}</span>
        </span>
        <button type="button" className="simbar-toggle" aria-expanded={open} aria-controls="simbar-panel" onClick={() => setOpen(!open)}>
          {open ? 'Hide' : 'Controls'}
        </button>
      </div>
      <div id="simbar-panel" className={`simbar-panel${open ? ' open' : ''}`}>
        <p>The people and messages are invented. No email is sent. Time only moves when you skip ahead.</p>
        {standIn ? <p>The AI itself has not been tested yet. Tonight a scripted stand-in follows keyword rules in its place.</p> : null}
        <div className="simbar-actions">
          <button type="button" disabled={busy} onClick={() => run(() => skipAhead('hour'))}>
            Skip 1 hour
          </button>
          <button type="button" disabled={busy} onClick={() => run(() => skipAhead('morning'))}>
            Skip to morning
          </button>
          <button type="button" disabled={busy} onClick={() => run(() => skipAhead('evening'))}>
            Skip to 9 PM
          </button>
          <button type="button" disabled={busy} onClick={() => run(restartExample)}>
            Start over
          </button>
        </div>
        <nav className="simbar-links" aria-label="All screens">
          <Link href="/check-in">Check-in</Link>
          <Link href="/tonight">Tonight</Link>
          <Link href="/morning">Morning</Link>
          <Link href="/handoff">Handoff</Link>
          <Link href="/deadlines">Deadlines</Link>
          <Link href="/banks">Banks</Link>
          <Link href="/phone">Phone plans</Link>
          <Link href="/visa">Visa</Link>
          <Link href="/facts">My facts</Link>
          <Link href="/demo">Demo night</Link>
          <Link href="/results">Test results</Link>
          <Link href="/install">{process.env.NIGHT_SHIFT_PHONE === '1' ? 'About this app' : 'Put it on your phone'}</Link>
        </nav>
      </div>
    </aside>
  );
}
