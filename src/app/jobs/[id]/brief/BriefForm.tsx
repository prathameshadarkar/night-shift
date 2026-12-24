'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';
import { reviewDraft } from '@/core/professor';
import type { BriefView } from '@/server/views';
import { approveAction } from '../../../actions';

type Chip = { id: string; label: string; on: boolean };

export function BriefForm({ view }: { view: BriefView }) {
  const router = useRouter();
  const [share, setShare] = useState<Chip[]>(view.share);
  const [agree, setAgree] = useState<Chip[]>(view.agree);
  const [wake, setWake] = useState<Chip[]>(view.wake);
  const [message, setMessage] = useState(view.firstMessage);
  const [editing, setEditing] = useState(view.studentWritesFirst && !view.firstMessage);
  const [error, setError] = useState('');
  const [busy, start] = useTransition();
  // The student's own draft is read for generic lines and claims with no saved fact behind them. It is never rewritten.
  const flags = useMemo(() => (view.studentWritesFirst ? reviewDraft(message, view.reviewFacts) : []), [message, view.studentWritesFirst, view.reviewFacts]);

  const flip = (list: Chip[], set: (c: Chip[]) => void, id: string) => set(list.map((c) => (c.id === id ? { ...c, on: !c.on } : c)));
  const on = (list: Chip[]) => list.filter((c) => c.on).map((c) => c.id);

  const approve = () =>
    start(async () => {
      const r = await approveAction(view.job.id, { share: on(share), agree: on(agree), wake: on(wake), firstMessage: message });
      if (r.ok && r.go) router.push(r.go);
      else if (!r.ok) setError(r.error);
    });

  const groups: { name: string; items: Chip[]; set: (c: Chip[]) => void; empty: string }[] = [
    { name: 'I may share', items: share, set: setShare, empty: 'Nothing to share in this job.' },
    { name: 'I may agree to', items: agree, set: setAgree, empty: 'Nothing. I will ask you before agreeing to anything.' },
    { name: 'Wake you if', items: wake, set: setWake, empty: 'Nothing. I will not wake you for this job.' },
  ];

  return (
    <>
      <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 20 }}>
        {groups.map((g) => (
          <div key={g.name} role="group" aria-label={g.name} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>{g.name}</h2>
            {g.items.length === 0 ? (
              <p style={{ fontSize: 15, lineHeight: 1.4, color: '#C6D8D8' }}>{g.empty}</p>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {g.items.map((c) => (
                  <button key={c.id} type="button" className="chip" aria-pressed={c.on} onClick={() => flip(g.items, g.set, c.id)}>
                    {c.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}

        <div style={{ borderRadius: 16, background: '#193A41', padding: '14px 16px', display: 'flex', gap: 12, alignItems: 'flex-start' }}>
          <svg aria-hidden="true" width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="#BFE6F2" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none', marginTop: 1 }}>
            <rect x="4" y="9.5" width="14" height="9.5" rx="2" />
            <path d="M7 9.5V7a4 4 0 0 1 8 0v2.5" />
          </svg>
          <div style={{ fontSize: 15, lineHeight: 1.45 }}>
            <strong>Always locked.</strong> I never send passport scans, government ID numbers or bank details, and I never pay, sign or accept an offer.
          </div>
        </div>

        <div className="on-light" style={{ borderRadius: 16, background: '#FFFFFF', color: '#0F2A30', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 14, fontWeight: 600, color: '#4C6569' }}>
            <span>First email, {view.sendsWhen}</span>
            <span>To: {view.to}</span>
          </div>
          {view.prompts.length > 0 ? (
            <div style={{ fontSize: 14, lineHeight: 1.45 }}>
              <strong>Before you write, ask yourself:</strong>
              <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                {view.prompts.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {editing ? (
            <>
              <label htmlFor="first-message" className="sr-only">
                Your first email
              </label>
              <textarea
                id="first-message"
                rows={5}
                value={message}
                maxLength={4000}
                onChange={(e) => setMessage(e.target.value)}
                style={{ border: '1.5px solid #6F8A8E', borderRadius: 10, padding: 10, resize: 'vertical', background: '#FFFFFF', color: '#0F2A30', font: '400 15px/1.45 var(--font)', width: '100%' }}
              />
            </>
          ) : (
            <div style={{ fontSize: 15, lineHeight: 1.45 }}>
              {message}{' '}
              <button type="button" onClick={() => setEditing(true)} style={{ border: 0, background: 'transparent', color: '#0F2A30', font: '600 14px/1.45 var(--font)', textDecoration: 'underline', padding: '2px 0', minHeight: 24 }}>
                Edit the words
              </button>
            </div>
          )}
          {view.studentWritesFirst ? <p style={{ fontSize: 14, lineHeight: 1.4, color: '#4C6569' }}>For this kind of job you write the first email yourself. I never write it for you.</p> : null}
          {flags.length > 0 ? (
            <div data-testid="draft-flags" aria-live="polite" style={{ background: '#FFF6D6', borderRadius: 12, padding: '10px 12px', fontSize: 14, lineHeight: 1.45 }}>
              <strong>{flags.length === 1 ? 'One line to look at again.' : `${flags.length} lines to look at again.`}</strong> I point at them. I never rewrite them.
              <ul style={{ margin: '6px 0 0', paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 6 }}>
                {flags.map((f, n) => (
                  <li key={`${n}-${f.sentence}`}>
                    <q>{f.sentence}</q> {f.why}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {editing ? (
            <button type="button" onClick={() => setEditing(false)} style={{ alignSelf: 'flex-start', minHeight: 32, border: 0, background: 'transparent', color: '#0F2A30', font: '600 14px var(--font)', textDecoration: 'underline', padding: 0 }}>
              Done editing
            </button>
          ) : null}
        </div>
      </div>

      <div style={{ marginTop: 'auto', padding: '0 16px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        {error ? (
          <p role="alert" className="field-error">
            {error}
          </p>
        ) : null}
        <button type="button" className="btn btn-sky" onClick={approve} disabled={busy}>
          {busy ? 'Approving…' : 'Approve and go to sleep'}
        </button>
      </div>
    </>
  );
}
