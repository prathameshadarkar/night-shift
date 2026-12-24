'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import type { Plan } from '@/core/types';
import { changePlanAction } from '../../../actions';

const BRANCH_NAME: Record<string, string> = { yes: 'Yes', no: 'No', silence: 'Silence', surprise: 'Surprise' };

export function PlanBody({ jobId, plan, editable, others, source }: { jobId: string; plan: Plan; editable: boolean; others: { tile: string; name: string }[]; source: string }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, start] = useTransition();

  const save = () =>
    start(async () => {
      const edits = plan.steps
        .filter((s) => s.branches.length > 0)
        .map((s) => ({ stepId: s.id, branches: s.branches.map((b) => ({ on: b.on, then: draft[`${s.id}:${b.on}`] ?? b.then })) }));
      const r = await changePlanAction(jobId, edits);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setEditing(false);
      setDraft({});
      setError('');
      router.refresh();
    });

  return (
    <>
      <ol style={{ listStyle: 'none', margin: 0, padding: '22px 16px 0', display: 'flex', flexDirection: 'column' }}>
        {plan.steps.map((s, i) => {
          const last = i === plan.steps.length - 1;
          const filled = s.status === 'done';
          return (
            <li key={s.id} style={{ display: 'grid', gridTemplateColumns: '26px minmax(0, 1fr)', gap: 12 }}>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                <span style={{ width: 14, height: 14, borderRadius: 7, background: '#BFE6F2', marginTop: 4, flex: 'none', boxShadow: filled ? '0 0 0 3px #0F2A30, 0 0 0 5px #BFE6F2' : 'none' }} />
                {last ? null : <span style={{ width: 2, flex: 1, background: '#3E666E' }} />}
              </div>
              <div style={{ paddingBottom: last ? 0 : 18, display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: '#A9C3C4' }}>
                  {s.when}
                  {filled ? ' · done' : ''}
                </div>
                <div style={{ fontSize: 17, lineHeight: 1.35, fontWeight: 700 }}>{s.title}</div>
                {s.branches.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 }}>
                    {s.branches.map((b) => {
                      const key = `${s.id}:${b.on}`;
                      return (
                        <div key={b.on} style={{ display: 'grid', gridTemplateColumns: '76px minmax(0, 1fr)', gap: 10, background: '#193A41', borderRadius: 12, padding: '10px 12px', fontSize: 15, lineHeight: 1.35, alignItems: editing ? 'center' : 'start' }}>
                          <strong style={{ color: '#BFE6F2' }}>{BRANCH_NAME[b.on]}</strong>
                          {editing ? (
                            <input
                              aria-label={`If the answer is ${BRANCH_NAME[b.on].toLowerCase()}`}
                              value={draft[key] ?? b.then}
                              maxLength={160}
                              onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
                              style={{ minHeight: 40, borderRadius: 8, border: '1.5px solid #6F9196', background: '#0F2A30', color: '#F2F7F5', padding: '0 10px', font: '500 15px var(--font)', width: '100%' }}
                            />
                          ) : (
                            <span style={b.dropped ? { textDecoration: 'line-through', color: '#A9C3C4' } : undefined}>
                              {b.then}
                              {b.dropped ? <span className="sr-only"> (no longer needed)</span> : null}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>

      {others.length > 0 ? (
        <div style={{ margin: '22px 16px 0', borderTop: '1px solid #3E666E', paddingTop: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h2 style={{ margin: 0, fontSize: 17, lineHeight: 1.2, fontWeight: 700, letterSpacing: '-0.01em' }}>Running at the same time</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
            {others.map((o, i) => (
              <div key={`${o.name}-${i}`} style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 15, fontWeight: 600 }}>
                <img src={`/art/${o.tile}.svg`} alt="" width={58} height={46} style={{ display: 'block', width: 58, height: 46, objectFit: 'cover', borderRadius: 12, flex: 'none' }} />
                {o.name}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div style={{ marginTop: 'auto', padding: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
        {source ? <p style={{ fontSize: 13, lineHeight: 1.4, color: '#A9C3C4' }}>Where I found their address and hours: {source}</p> : null}
        {plan.version > 1 ? <p style={{ fontSize: 14, lineHeight: 1.4, color: '#A9C3C4' }}>Version {plan.version}. {plan.reason}</p> : null}
        {error ? (
          <p role="alert" className="field-error">
            {error}
          </p>
        ) : null}
        {editable ? (
          editing ? (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr', gap: 10 }}>
              <button type="button" className="btn btn-ghost-night" disabled={busy} onClick={() => { setEditing(false); setDraft({}); setError(''); }}>
                Cancel
              </button>
              <button type="button" className="btn btn-sky" disabled={busy} onClick={save}>
                Save my changes
              </button>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr', gap: 10 }}>
              <button type="button" className="btn btn-ghost-night" onClick={() => setEditing(true)}>
                Change it
              </button>
              <Link href={`/jobs/${jobId}/brief`} className="btn btn-sky">
                Set my limits
              </Link>
            </div>
          )
        ) : (
          <Link href={`/jobs/${jobId}`} className="btn btn-sky">
            See what I&apos;m doing
          </Link>
        )}
      </div>
    </>
  );
}
