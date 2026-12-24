'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { stopEverythingAction, turnBackOnAction } from '../actions';

/** "Stop everything" works at once: one tap, no confirmation step in the way. */
export function TonightButtons({ stopped, anything }: { stopped: boolean; anything: boolean }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState('');

  const run = (action: typeof stopEverythingAction) =>
    start(async () => {
      const r = await action();
      setError(r.ok ? '' : r.error);
      router.refresh();
    });

  return (
    <div style={{ marginTop: 'auto', padding: '14px 16px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
      {error ? (
        <p role="alert" className="field-error">
          {error}
        </p>
      ) : null}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
        {stopped ? (
          <button type="button" className="btn btn-ghost-night" style={{ minHeight: 50 }} disabled={busy} onClick={() => run(turnBackOnAction)}>
            Turn back on
          </button>
        ) : (
          <button type="button" className="btn btn-ghost-night" style={{ minHeight: 50 }} disabled={busy || !anything} onClick={() => run(stopEverythingAction)}>
            Stop everything
          </button>
        )}
        <Link href="/handoff" className="btn btn-sky" style={{ minHeight: 50 }}>
          New handoff
        </Link>
      </div>
    </div>
  );
}
