'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition, type CSSProperties } from 'react';
import type { DeadlineCard } from '@/server/deadlines';
import { changeDateAction, deleteDeadlineAction, moveReminderAction, type SaveResult } from './actions';

const field: CSSProperties = { minHeight: 44, borderRadius: 12, border: '1.5px solid #6F8A8E', padding: '0 12px', font: '500 16px var(--font)', color: '#0F2A30', background: '#FFFFFF', maxWidth: '100%' };
const small: CSSProperties = { minHeight: 44, padding: '0 14px', borderRadius: 12, border: '1.5px solid #0F2A30', background: 'transparent', color: '#0F2A30', font: '600 15px var(--font)' };

/** One confirmed deadline: both time zones, a countdown, its reminder, and what the student can do with it. */
export function SavedDeadline({ card, zoneName }: { card: DeadlineCard; zoneName: string }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [date, setDate] = useState(card.local.date);
  const [time, setTime] = useState(card.local.time);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, start] = useTransition();

  const run = (action: () => Promise<SaveResult>, after: (r: SaveResult & { ok: true }) => void) =>
    start(async () => {
      const r = await action();
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setError('');
      after(r);
      router.refresh();
    });

  return (
    <article aria-label={card.title} data-deadline={card.title} style={{ background: '#EEF5F5', borderRadius: 18, padding: '14px 16px 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10 }}>
        <h3 style={{ margin: 0, fontSize: 19, lineHeight: 1.2, fontWeight: 700 }}>{card.title}</h3>
        <span style={{ fontSize: 14, fontWeight: 600, whiteSpace: 'nowrap' }}>{card.passed ? 'Passed' : card.countdown}</span>
      </div>
      <div data-both style={{ fontSize: 16, lineHeight: 1.4, fontWeight: 600 }}>
        {card.both}
      </div>
      <div style={{ fontSize: 14, lineHeight: 1.45, color: '#4C6569' }}>
        From the email: &ldquo;<span style={{ overflowWrap: 'anywhere' }}>{card.sentence}</span>&rdquo;
      </div>

      {card.reminder ? (
        <div data-reminder style={{ fontSize: 15, lineHeight: 1.42 }}>
          <span style={{ color: '#4C6569' }}>Reminder: </span>
          {card.reminder.when}, your time. {card.reminder.note ?? ''}
        </div>
      ) : null}
      {card.offerReminderMove ? (
        <div style={{ background: '#FFF6D6', borderRadius: 12, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 8, fontSize: 15, lineHeight: 1.42 }}>
          <span>Your reminder is still set for the old date. Move the reminder too?</span>
          <button type="button" style={{ ...small, alignSelf: 'flex-start' }} disabled={busy} onClick={() => run(() => moveReminderAction(card.id), () => setNote('Reminder moved.'))}>
            Move the reminder
          </button>
        </div>
      ) : null}

      {card.job ? (
        <Link href={card.job.href} style={{ fontSize: 15, fontWeight: 600, minHeight: 32, display: 'inline-flex', alignItems: 'center' }}>
          Being handled: {card.job.title}
        </Link>
      ) : null}
      {card.handoff ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <p data-advice style={{ fontSize: 15, lineHeight: 1.42 }}>
            {card.handoff.line}
          </p>
          <Link href={card.handoff.href} className="btn btn-ink" style={{ minHeight: 46, fontSize: 16 }}>
            {card.handoff.askTonight ? 'Ask them tonight' : 'Hand this off'}
          </Link>
        </div>
      ) : null}

      {editing ? (
        <fieldset style={{ border: 0, margin: 0, padding: 0, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <legend style={{ fontSize: 15, fontWeight: 700, padding: 0, marginBottom: 6 }}>New date and time, in {zoneName} time</legend>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <label className="sr-only" htmlFor={`${card.id}-date`}>
              Date
            </label>
            <input id={`${card.id}-date`} type="date" value={date} onChange={(e) => setDate(e.target.value)} style={field} />
            <label className="sr-only" htmlFor={`${card.id}-time`}>
              Time
            </label>
            <input id={`${card.id}-time`} type="time" value={time} onChange={(e) => setTime(e.target.value)} style={field} />
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button
              type="button"
              className="btn btn-ink"
              style={{ minHeight: 44, fontSize: 15 }}
              disabled={busy}
              onClick={() =>
                run(
                  () => changeDateAction(card.id, date, time),
                  (r) => {
                    setEditing(false);
                    setNote(r.reminderMoved ? 'Date changed. I moved the reminder with it.' : 'Date changed.');
                  },
                )
              }
            >
              Save the new date
            </button>
            <button type="button" style={small} disabled={busy} onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </fieldset>
      ) : (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button type="button" style={small} disabled={busy} onClick={() => { setEditing(true); setConfirmDelete(false); setNote(''); }}>
            Change the date
          </button>
          {confirmDelete ? (
            <>
              <button type="button" style={{ ...small, background: '#0F2A30', color: '#FFFFFF' }} disabled={busy} onClick={() => run(() => deleteDeadlineAction(card.id), () => undefined)}>
                Yes, delete it
              </button>
              <button type="button" style={small} disabled={busy} onClick={() => setConfirmDelete(false)}>
                Keep it
              </button>
            </>
          ) : (
            <button type="button" style={small} disabled={busy} onClick={() => setConfirmDelete(true)}>
              Delete
            </button>
          )}
        </div>
      )}
      {note ? (
        <p role="status" style={{ fontSize: 15, lineHeight: 1.4 }}>
          {note}
        </p>
      ) : null}
      {error ? (
        <p role="alert" style={{ fontSize: 15, lineHeight: 1.4, color: '#8A2A12', fontWeight: 600 }}>
          {error}
        </p>
      ) : null}
    </article>
  );
}
