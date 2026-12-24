'use client';

// The parts of the visa reminders screen that change things.
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import type { VisaStep } from '@/server/visa/data';
import type { DateView } from '@/server/visa/dates';
import { addDateAction, chooseConsulateAction, playNextExampleAction, removeDateAction, setStepAction } from './actions';

const input = { minHeight: 48, width: '100%', borderRadius: 14, border: '1.5px solid #6F8A8E', padding: '0 14px', font: '500 16px var(--font)', color: '#0F2A30', background: '#FFFFFF' } as const;
const label = { fontSize: 15, fontWeight: 600 } as const;
const card = { background: '#EEF5F5', borderRadius: 18, padding: '15px 16px' } as const;
const muted = { fontSize: 14, lineHeight: 1.45, color: '#4C6569' } as const;
const small = { minHeight: 44, borderRadius: 12, border: '1.5px solid #0F2A30', background: 'transparent', color: '#0F2A30', font: '600 15px var(--font)', padding: '0 14px' } as const;
const ink = { minHeight: 50, borderRadius: 14, border: 0, background: '#0F2A30', color: '#FFFFFF', font: '700 16px var(--font)', padding: '0 14px' } as const;
const errorText = { fontSize: 15, lineHeight: 1.4, color: '#8A2A12', fontWeight: 600, margin: 0 } as const;
const status = { ...muted, margin: 0, minHeight: 20, color: '#0F2A30', fontWeight: 600 } as const;

type Option = { id: string; label: string };

export function ConsulatePicker({ consulates, visaTypes, current }: { consulates: Option[]; visaTypes: Option[]; current: { consulateId: string; visaType: string } | null }) {
  const router = useRouter();
  const [consulate, setConsulate] = useState(current?.consulateId ?? '');
  const [type, setType] = useState(current?.visaType ?? visaTypes[0]?.id ?? '');
  const [problem, setProblem] = useState('');
  const [done, setDone] = useState('');
  const [busy, start] = useTransition();

  const save = () =>
    start(async () => {
      const r = await chooseConsulateAction(consulate, type);
      setProblem(r.ok ? '' : r.message);
      setDone(r.ok ? r.message : '');
      if (r.ok) router.refresh();
    });

  return (
    <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <label htmlFor="consulate" style={label}>
          Consulate (sample list)
        </label>
        <select id="consulate" style={input} value={consulate} onChange={(e) => { setConsulate(e.target.value); setDone(''); }}>
          <option value="">Choose one</option>
          {consulates.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <label htmlFor="visa-type" style={label}>
          Visa type (sample list)
        </label>
        <select id="visa-type" style={input} value={type} onChange={(e) => { setType(e.target.value); setDone(''); }}>
          {visaTypes.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
      </div>
      {problem ? (
        <p role="alert" style={errorText}>
          {problem}
        </p>
      ) : null}
      <p role="status" aria-live="polite" style={status}>
        {done}
      </p>
      <button type="button" style={ink} disabled={busy} onClick={save}>
        Follow this consulate
      </button>
    </div>
  );
}

export function ExamplePlayer({ played, total }: { played: number; total: number }) {
  const router = useRouter();
  const [message, setMessage] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, start] = useTransition();

  const play = () =>
    start(async () => {
      const r = await playNextExampleAction();
      setMessage(r.ok ? r.message : '');
      setProblem(r.ok ? '' : r.message);
      router.refresh();
    });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <p style={{ ...muted, margin: 0 }} data-testid="examples-played">
        {played} of {total} example updates played.
      </p>
      <p role="status" aria-live="polite" style={status}>
        {message}
      </p>
      {problem ? (
        <p role="alert" style={errorText}>
          {problem}
        </p>
      ) : null}
      {played < total ? (
        <button type="button" style={{ ...small, minHeight: 48 }} disabled={busy} onClick={play}>
          Play the next example update
        </button>
      ) : (
        <p style={{ ...muted, margin: 0 }}>All six have been played. &quot;Start over&quot; in the simulation bar resets them.</p>
      )}
    </div>
  );
}

export function StepList({ steps }: { steps: (VisaStep & { done: boolean })[] }) {
  const router = useRouter();
  const [ticked, setTicked] = useState<Record<string, boolean>>(Object.fromEntries(steps.map((s) => [s.id, s.done])));
  const [problem, setProblem] = useState('');
  const [, start] = useTransition();

  const toggle = (id: string, done: boolean) => {
    setTicked({ ...ticked, [id]: done });
    start(async () => {
      const r = await setStepAction(id, done);
      if (!r.ok) {
        setTicked((t) => ({ ...t, [id]: !done }));
        setProblem(r.message);
        return;
      }
      setProblem('');
      router.refresh();
    });
  };

  return (
    <>
      {problem ? (
        <p role="alert" style={errorText}>
          {problem}
        </p>
      ) : null}
      <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
        {steps.map((s, i) => (
          <li key={s.id} data-step={s.id} style={{ ...card, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label style={{ display: 'flex', gap: 12, alignItems: 'center', minHeight: 44, cursor: 'pointer', fontSize: 17, fontWeight: 700, lineHeight: 1.3 }}>
              <input type="checkbox" checked={!!ticked[s.id]} onChange={(e) => toggle(s.id, e.target.checked)} style={{ width: 24, height: 24, flex: 'none', accentColor: '#0F2A30' }} />
              <span>
                {i + 1}. {s.title}
              </span>
            </label>
            <div style={{ fontSize: 15, lineHeight: 1.45 }}>{s.what}</div>
            {s.links.map((l) => (
              <a key={l.url} href={l.url} rel="noreferrer" style={{ fontSize: 15, fontWeight: 600, minHeight: 28, display: 'inline-flex', alignItems: 'center' }}>
                {l.label}
              </a>
            ))}
            {s.unchecked ? (
              <div style={muted}>
                Official site: {s.unchecked}. Link not checked yet: open {s.unchecked} yourself.
              </div>
            ) : null}
          </li>
        ))}
      </ol>
    </>
  );
}

export function DateList({ dates, kinds, zones }: { dates: DateView[]; kinds: Option[]; zones: { home: string; their: string } }) {
  const router = useRouter();
  const [kind, setKind] = useState(kinds[0]?.id ?? '');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [zone, setZone] = useState('home');
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState('');
  const [done, setDone] = useState('');
  const [busy, start] = useTransition();

  const add = () =>
    start(async () => {
      const r = await addDateAction({ kind, date, time, zone, note });
      if (!r.ok) {
        setProblem(r.message);
        setDone('');
        return;
      }
      setProblem('');
      setDone(r.message);
      setDate('');
      setTime('');
      setNote('');
      router.refresh();
    });

  const remove = (id: string) =>
    start(async () => {
      const r = await removeDateAction(id);
      setProblem(r.ok ? '' : r.message);
      setDone(r.ok ? r.message : '');
      router.refresh();
    });

  return (
    <>
      {dates.length === 0 ? <p style={{ margin: 0, fontSize: 15, lineHeight: 1.45 }}>No dates yet.</p> : null}
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
        {dates.map((d) => (
          <li key={d.id} data-date={d.label} style={{ ...card, display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>{d.label}</h3>
              <span style={{ fontSize: 14, fontWeight: 600 }}>{d.when}</span>
            </div>
            <div style={{ fontSize: 16, lineHeight: 1.4 }}>{d.mine}</div>
            {d.there ? <div style={muted}>{d.there}</div> : null}
            {d.note ? <div style={muted}>{d.note}</div> : null}
            <button type="button" style={{ ...small, alignSelf: 'flex-start', marginTop: 4 }} disabled={busy} aria-label={`Remove ${d.label}, ${d.mine}`} onClick={() => remove(d.id)}>
              Remove
            </button>
          </li>
        ))}
      </ul>

      <div style={{ ...card, background: '#FFFFFF', border: '1.5px solid #CFDCDC', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>Add a date</h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label htmlFor="date-kind" style={label}>
            What is it for
          </label>
          <select id="date-kind" style={input} value={kind} onChange={(e) => setKind(e.target.value)}>
            {kinds.map((k) => (
              <option key={k.id} value={k.id}>
                {k.label}
              </option>
            ))}
          </select>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label htmlFor="date-day" style={label}>
              Date
            </label>
            <input id="date-day" type="date" style={input} value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label htmlFor="date-time" style={label}>
              Time, if any
            </label>
            <input id="date-time" type="time" style={input} value={time} onChange={(e) => setTime(e.target.value)} />
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label htmlFor="date-zone" style={label}>
            Where it happens
          </label>
          <select id="date-zone" style={input} value={zone} onChange={(e) => setZone(e.target.value)}>
            <option value="home">In {zones.home} time (mine)</option>
            <option value="their">In {zones.their} time (theirs)</option>
          </select>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label htmlFor="date-note" style={label}>
            Note, if you want one
          </label>
          <input id="date-note" style={input} value={note} maxLength={80} placeholder="Orientation week" onChange={(e) => setNote(e.target.value)} />
          <span style={muted}>No document numbers here, please.</span>
        </div>
        {problem ? (
          <p role="alert" style={errorText}>
            {problem}
          </p>
        ) : null}
        <p role="status" aria-live="polite" style={status}>
          {done}
        </p>
        <button type="button" style={ink} disabled={busy} onClick={add}>
          Save this date
        </button>
      </div>
    </>
  );
}
