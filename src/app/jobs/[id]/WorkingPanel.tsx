'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import type { WorkStep } from '@/server/views';
import { stopJobAction, takeOverAction } from '../../actions';

/**
 * The steps shown are the real decision log for the latest message. "Replay" walks
 * through those same steps again, one at a time. It never invents a step.
 */
export function WorkingPanel({ jobId, heading, steps, planChange, stopped, takenOver }: { jobId: string; heading: string; steps: WorkStep[]; planChange: string | null; stopped: boolean; takenOver: boolean }) {
  const router = useRouter();
  const [shown, setShown] = useState(steps.length);
  const [error, setError] = useState('');
  const [busy, start] = useTransition();
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearInterval(timer.current);
  }, []);

  const replay = () => {
    if (timer.current) clearInterval(timer.current);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShown(steps.length);
      return;
    }
    setShown(0);
    timer.current = setInterval(() => {
      setShown((n) => {
        if (n + 1 >= steps.length && timer.current) clearInterval(timer.current);
        return Math.min(steps.length, n + 1);
      });
    }, 1600);
  };

  const run = (action: (id: string) => ReturnType<typeof stopJobAction>) =>
    start(async () => {
      const r = await action(jobId);
      if (!r.ok) setError(r.error);
      else if (r.go) router.push(r.go);
      router.refresh();
    });

  const off = stopped || takenOver;

  return (
    <>
      <div style={{ padding: '22px 16px 0', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h2 style={{ margin: 0, fontSize: 20, lineHeight: 1.2, fontWeight: 700, letterSpacing: '-0.01em' }}>{heading}</h2>
        <ol aria-live="polite" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column' }}>
          {steps.map((s, i) => {
            const done = s.done && i < shown;
            const now = i === shown || (!s.done && i < shown);
            return (
              <li
                key={`${i}-${s.title}`}
                data-step={done ? 'done' : now ? 'now' : 'waiting'}
                style={{ display: 'grid', gridTemplateColumns: '30px minmax(0, 1fr)', gap: 12, padding: '9px 12px 9px 10px', borderRadius: 14, background: now ? '#24505A' : 'transparent', color: done || now ? '#F2F7F5' : '#A9C3C4' }}
              >
                <span style={{ width: 28, height: 28, borderRadius: 14, border: `2px solid ${done || now ? '#BFE6F2' : '#6F9196'}`, background: done ? '#BFE6F2' : 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#0F2A30' }}>
                  {done ? (
                    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M3 8.5l3.2 3L13 4.5" />
                    </svg>
                  ) : null}
                </span>
                <span style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                  <strong style={{ fontSize: 16, lineHeight: 1.3 }}>{s.title}</strong>
                  <span style={{ fontSize: 15, lineHeight: 1.38 }}>{s.note}</span>
                </span>
              </li>
            );
          })}
        </ol>
      </div>

      {planChange ? (
        <div className="on-light" style={{ margin: '14px 16px 0', background: '#FFF6D6', color: '#0F2A30', borderRadius: 16, padding: '13px 15px', fontSize: 15, lineHeight: 1.42 }}>
          <strong>Plan changed.</strong> {planChange}
        </div>
      ) : null}

      <div style={{ marginTop: 'auto', padding: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
        {error ? (
          <p role="alert" className="field-error">
            {error}
          </p>
        ) : null}
        {off ? <p style={{ fontSize: 15, lineHeight: 1.4, color: '#C6D8D8' }}>{stopped ? 'This job is stopped. I will not send anything more in it.' : 'You took over this conversation. I will not send anything more in it.'}</p> : null}
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <Link href={`/jobs/${jobId}/conversation`} style={{ fontSize: 15, fontWeight: 600, color: '#BFE6F2', minHeight: 32, display: 'inline-flex', alignItems: 'center' }}>
            See the whole conversation
          </Link>
          {takenOver ? (
            <Link href={`/jobs/${jobId}/conversation?reply=1`} style={{ fontSize: 15, fontWeight: 600, color: '#BFE6F2', minHeight: 32, display: 'inline-flex', alignItems: 'center' }}>
              Write to them yourself
            </Link>
          ) : null}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
          <button type="button" className="btn btn-ghost-night" style={{ minHeight: 48 }} disabled={busy || off} onClick={() => run(stopJobAction)}>
            Stop
          </button>
          <button type="button" className="btn btn-ghost-night" style={{ minHeight: 48 }} disabled={busy || off} onClick={() => run(takeOverAction)}>
            Take over
          </button>
          <button type="button" className="btn btn-sky" style={{ minHeight: 48, fontSize: 16 }} disabled={steps.length === 0} onClick={replay}>
            Replay
          </button>
        </div>
      </div>
    </>
  );
}
