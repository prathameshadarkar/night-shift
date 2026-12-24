'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { saveCallAnswerAction } from './actions';

/** A place to type or paste what they said on the phone, so the plan can move on. */
export function CallAnswerBox({ jobId, who, done }: { jobId: string; who: string; done: boolean }) {
  const router = useRouter();
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, start] = useTransition();

  const save = () =>
    start(async () => {
      const r = await saveCallAnswerAction(jobId, text);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setText('');
      setError('');
      router.refresh();
    });

  return (
    <div className="on-light" style={{ background: '#FFFFFF', color: '#0F2A30', borderRadius: 16, padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
      <label htmlFor="call-answer" style={{ fontSize: 15, fontWeight: 600 }}>
        {done ? `Anything else ${who} said?` : `What did ${who} say?`}
      </label>
      <textarea
        id="call-answer"
        rows={4}
        value={text}
        maxLength={2000}
        onChange={(e) => {
          setText(e.target.value);
          setError('');
        }}
        style={{ border: '1.5px solid #6F8A8E', borderRadius: 10, padding: 10, resize: 'vertical', background: '#FFFFFF', color: '#0F2A30', font: '400 15px/1.45 var(--font)', width: '100%' }}
      />
      <p style={{ fontSize: 14, lineHeight: 1.4, color: '#4C6569' }}>Type it or paste it. Leave out card, bank and ID numbers. This is saved for you and sent to nobody.</p>
      {error ? (
        <p role="alert" style={{ fontSize: 15, lineHeight: 1.4, color: '#8A2A12', fontWeight: 600 }}>
          {error}
        </p>
      ) : null}
      <button type="button" className="btn btn-ink" disabled={busy || !text.trim()} onClick={save}>
        {busy ? 'Saving…' : 'Save their answer'}
      </button>
    </div>
  );
}
