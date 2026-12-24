'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { bringBackAction, decideLaterAction, notNowAction, remindAtCheckInAction, type Result } from '../actions';

function useAction() {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState('');
  const run = (action: () => Promise<Result>) =>
    start(async () => {
      const r = await action();
      setError(r.ok ? '' : r.error);
      router.refresh();
    });
  return { busy, error, run };
}

export function DecideLater({ itemId }: { itemId: string }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <button type="button" className="btn btn-ghost-day" style={{ minHeight: 48 }} disabled={busy} onClick={() => run(() => decideLaterAction(itemId))}>
        Decide later
      </button>
      {error ? (
        <p role="alert" className="field-error" style={{ gridColumn: '1 / -1' }}>
          {error}
        </p>
      ) : null}
    </>
  );
}

export function BringBack({ itemId, title }: { itemId: string; title: string }) {
  const { busy, run } = useAction();
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, fontSize: 15, lineHeight: 1.4, background: '#EEF5F5', borderRadius: 12, padding: '8px 12px' }}>
      <span>Put aside for later: {title}</span>
      <button type="button" disabled={busy} onClick={() => run(() => bringBackAction(itemId))} style={{ minHeight: 44, border: 0, background: 'transparent', color: '#0F2A30', font: '600 15px var(--font)', textDecoration: 'underline', flex: 'none' }}>
        Bring it back
      </button>
    </div>
  );
}

export function TonightSuggestion({ kind, checkin, reminded }: { kind: string; checkin: string; reminded: boolean }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <div style={{ fontSize: 15, lineHeight: 1.42 }}>
        {reminded ? `Saved. It will be at the top of your ${checkin} check-in. Nothing is sent until you approve it.` : `I will bring it up at your ${checkin} check-in, while their offices are still open. Nothing is sent until you approve it.`}
      </div>
      {error ? (
        <p role="alert" style={{ fontSize: 15, color: '#8A2A12', fontWeight: 600 }}>
          {error}
        </p>
      ) : null}
      <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: 10 }}>
        <button type="button" className="btn btn-ink" style={{ minHeight: 48, fontSize: 16 }} disabled={busy || reminded} onClick={() => run(() => remindAtCheckInAction(kind))}>
          {reminded ? `Reminder set for ${checkin}` : `Remind me at ${checkin}`}
        </button>
        <button type="button" className="btn btn-ghost-day" style={{ minHeight: 48 }} disabled={busy} onClick={() => run(() => notNowAction([kind], 'dismissed'))}>
          Not now
        </button>
      </div>
    </>
  );
}
