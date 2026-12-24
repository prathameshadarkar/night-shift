'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { notNowAction, setModeAction, suggestAgainAction } from '../actions';

const MODES: { id: 'wait' | 'suggest' | 'small'; name: string; note: string }[] = [
  { id: 'wait', name: 'Wait for me', note: 'I only work on what you hand me.' },
  { id: 'suggest', name: 'Suggest', note: 'I look ahead and prepare drafts. You approve before anything is sent.' },
  { id: 'small', name: 'Small things', note: 'I also move reminders and look things up. Messages still need your OK.' },
];

/** How far the agent goes without asking. No setting lets it send, share or agree without approved limits. */
export function ModePicker({ mode }: { mode: 'wait' | 'suggest' | 'small' }) {
  const router = useRouter();
  const [current, setCurrent] = useState(mode);
  const [error, setError] = useState('');
  const [busy, start] = useTransition();

  const pick = (id: (typeof MODES)[number]['id']) =>
    start(async () => {
      const before = current;
      setCurrent(id);
      const r = await setModeAction(id);
      if (!r.ok) {
        setCurrent(before);
        setError(r.error);
        return;
      }
      setError('');
      router.refresh();
    });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <h2 id="mode-heading" style={{ margin: 0, fontSize: 18, lineHeight: 1.2, fontWeight: 700, letterSpacing: '-0.01em' }}>
        How much should I do without asking?
      </h2>
      <div role="group" aria-labelledby="mode-heading" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 4, background: '#193A41', borderRadius: 16, padding: 4 }}>
        {MODES.map((m) => {
          const on = m.id === current;
          return (
            <button
              key={m.id}
              type="button"
              aria-pressed={on}
              disabled={busy}
              onClick={() => pick(m.id)}
              style={{ minHeight: 46, border: 0, borderRadius: 12, background: on ? '#BFE6F2' : 'transparent', color: on ? '#0F2A30' : '#F2F7F5', font: '600 15px var(--font)', padding: '0 4px' }}
            >
              {m.name}
            </button>
          );
        })}
      </div>
      <div aria-live="polite" style={{ fontSize: 15, lineHeight: 1.42, color: '#C6D8D8', minHeight: 43 }}>
        {MODES.find((m) => m.id === current)?.note}
      </div>
      {error ? (
        <p role="alert" className="field-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function NotTonight({ kinds }: { kinds: string[] }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const go = () =>
    start(async () => {
      if (kinds.length > 0) await notNowAction(kinds, 'snoozed');
      router.push('/tonight');
      router.refresh();
    });
  return (
    <div style={{ marginTop: 'auto', padding: '14px 16px 16px' }}>
      <button type="button" className="btn btn-ghost-night" style={{ minHeight: 50, width: '100%' }} disabled={busy} onClick={go}>
        Not tonight
      </button>
    </div>
  );
}

/**
 * Kinds of suggestion the student turned down twice. They stay off until switched back on here.
 * The list only appears when there is something in it.
 */
export function StoppedList({ stopped }: { stopped: { kind: string; label: string }[] }) {
  const router = useRouter();
  const [error, setError] = useState('');
  const [busy, start] = useTransition();
  if (stopped.length === 0) return null;

  const turnOn = (kind: string) =>
    start(async () => {
      const r = await suggestAgainAction(kind);
      setError(r.ok ? '' : r.error);
      router.refresh();
    });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 18, lineHeight: 1.2, fontWeight: 700, letterSpacing: '-0.01em' }}>What I&apos;ve stopped suggesting</h2>
      <p style={{ fontSize: 15, lineHeight: 1.42, color: '#C6D8D8' }}>You turned these down twice, so I stopped raising them.</p>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
        {stopped.map((s) => (
          <li key={s.kind} data-stopped={s.kind} style={{ display: 'flex', gap: 12, alignItems: 'center', justifyContent: 'space-between', padding: '10px 12px', borderRadius: 14, background: '#193A41' }}>
            <span style={{ fontSize: 15, lineHeight: 1.35 }}>{s.label}</span>
            <button
              type="button"
              disabled={busy}
              onClick={() => turnOn(s.kind)}
              aria-label={`Turn back on: ${s.label}`}
              style={{ flex: 'none', minHeight: 44, padding: '0 12px', borderRadius: 12, border: '1.5px solid #6F9196', background: 'transparent', color: '#F2F7F5', font: '600 15px var(--font)' }}
            >
              Turn back on
            </button>
          </li>
        ))}
      </ul>
      {error ? (
        <p role="alert" className="field-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
