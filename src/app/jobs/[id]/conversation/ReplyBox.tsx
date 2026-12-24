'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { replyAction } from '../../../actions';

/** The student answers in their own words. The message still passes the safety check before it goes. */
export function ReplyBox({ jobId, itemId, about, initial }: { jobId: string; itemId: string | null; about: string | null; initial: string }) {
  const router = useRouter();
  const [text, setText] = useState(initial);
  const [error, setError] = useState('');
  const [busy, start] = useTransition();

  const send = () =>
    start(async () => {
      const r = await replyAction(jobId, text, itemId);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      router.push(r.go ?? `/jobs/${jobId}/conversation`);
      router.refresh();
    });

  return (
    <div className="on-light" style={{ margin: '0 16px 16px', borderRadius: 16, background: '#FFFFFF', color: '#0F2A30', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
      <label htmlFor="own-reply" style={{ fontSize: 14, fontWeight: 600, color: '#4C6569' }}>
        {about ? `Your answer. ${about}` : 'Your answer, in your own words'}
      </label>
      <textarea
        id="own-reply"
        rows={5}
        value={text}
        maxLength={4000}
        onChange={(e) => {
          setText(e.target.value);
          setError('');
        }}
        style={{ border: '1.5px solid #6F8A8E', borderRadius: 10, padding: 10, resize: 'vertical', background: '#FFFFFF', color: '#0F2A30', font: '400 15px/1.45 var(--font)', width: '100%' }}
      />
      <p style={{ fontSize: 14, lineHeight: 1.4, color: '#4C6569' }}>This goes out as you, not as your assistant. Passport, bank and ID numbers are still blocked.</p>
      {error ? (
        <p role="alert" style={{ fontSize: 15, lineHeight: 1.4, color: '#8A2A12', fontWeight: 600 }}>
          {error}
        </p>
      ) : null}
      <button type="button" className="btn btn-ink" disabled={busy || !text.trim()} onClick={send}>
        {busy ? 'Sending…' : 'Send this as me'}
      </button>
    </div>
  );
}
