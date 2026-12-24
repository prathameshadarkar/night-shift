'use client';

// The parts of "My facts and limits" that change things: the list of facts, the
// student's own settings, and "delete everything".
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import type { FactRow } from '@/server/facts';
import { addFactAction, deleteEverythingAction, deleteFactAction, editFactAction, saveSettingsAction } from './actions';

const input = { minHeight: 48, width: '100%', borderRadius: 14, border: '1.5px solid #6F8A8E', padding: '0 14px', font: '500 16px var(--font)', color: '#0F2A30', background: '#FFFFFF' } as const;
const label = { fontSize: 15, fontWeight: 600 } as const;
const card = { background: '#EEF5F5', borderRadius: 18, padding: '15px 16px' } as const;
const muted = { fontSize: 14, lineHeight: 1.45, color: '#4C6569' } as const;
const small = { minHeight: 44, borderRadius: 12, border: '1.5px solid #0F2A30', background: 'transparent', color: '#0F2A30', font: '600 15px var(--font)', padding: '0 14px' } as const;
const smallInk = { ...small, background: '#0F2A30', color: '#FFFFFF' } as const;
const danger = { ...small, border: '1.5px solid #8A2A12', color: '#8A2A12' } as const;
const dangerSolid = { ...small, border: '1.5px solid #8A2A12', background: '#8A2A12', color: '#FFFFFF' } as const;
const errorText = { fontSize: 15, lineHeight: 1.4, color: '#8A2A12', fontWeight: 600, margin: 0 } as const;

type Draft = { label: string; value: string; kind: string };

function KindPicker({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <label htmlFor={id} style={label}>
        What kind of fact
      </label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} style={input}>
        <option value="normal">Ordinary</option>
        <option value="student_id">Student ID (starts switched off in every job)</option>
      </select>
    </div>
  );
}

export function FactsEditor({ facts }: { facts: FactRow[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>({ label: '', value: '', kind: 'normal' });
  const [fresh, setFresh] = useState<Draft>({ label: '', value: '', kind: 'normal' });
  const [problem, setProblem] = useState<{ where: string; message: string } | null>(null);
  const [done, setDone] = useState('');
  const [busy, start] = useTransition();

  const finish = (where: string, r: { ok: boolean; message: string }, after: () => void) => {
    if (!r.ok) {
      setProblem({ where, message: r.message });
      setDone('');
      return;
    }
    setProblem(null);
    setDone(r.message);
    after();
    router.refresh();
  };

  const save = (key: string) => start(async () => finish(key, await editFactAction(key, draft), () => setEditing(null)));
  const remove = (key: string) => start(async () => finish(key, await deleteFactAction(key), () => setConfirming(null)));
  const add = () => start(async () => finish('new', await addFactAction(fresh), () => setFresh({ label: '', value: '', kind: 'normal' })));

  return (
    <>
      <p role="status" aria-live="polite" style={{ ...muted, margin: 0, minHeight: 20, color: '#0F2A30', fontWeight: 600 }}>
        {done}
      </p>
      {facts.length === 0 ? <p style={{ fontSize: 15, lineHeight: 1.45, margin: 0 }}>Nothing is saved. I know nothing about you beyond your first name and time zones.</p> : null}
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
        {facts.map((f) => (
          <li key={f.key} data-fact={f.key} style={{ ...card, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {editing === f.key ? (
              <>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <label htmlFor={`name-${f.key}`} style={label}>
                    Name
                  </label>
                  <input id={`name-${f.key}`} style={input} value={draft.label} maxLength={60} onChange={(e) => setDraft({ ...draft, label: e.target.value })} />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <label htmlFor={`value-${f.key}`} style={label}>
                    The fact
                  </label>
                  <input id={`value-${f.key}`} style={input} value={draft.value} maxLength={300} onChange={(e) => setDraft({ ...draft, value: e.target.value })} />
                </div>
                <KindPicker id={`kind-${f.key}`} value={draft.kind} onChange={(kind) => setDraft({ ...draft, kind })} />
                {problem?.where === f.key ? (
                  <p role="alert" style={errorText}>
                    {problem.message}
                  </p>
                ) : null}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button type="button" style={smallInk} disabled={busy} onClick={() => save(f.key)}>
                    Save changes
                  </button>
                  <button type="button" style={small} disabled={busy} onClick={() => { setEditing(null); setProblem(null); }}>
                    Cancel
                  </button>
                </div>
              </>
            ) : (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
                  <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>{f.label}</h3>
                  <span style={{ fontSize: 14, fontWeight: 600 }}>{f.kindLabel}</span>
                </div>
                <div style={{ fontSize: 16, lineHeight: 1.4, overflowWrap: 'anywhere' }}>{f.value}</div>
                <div style={muted}>{f.kindNote}</div>
                {confirming === f.key ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <p style={{ margin: 0, fontSize: 15, lineHeight: 1.4, fontWeight: 600 }}>Delete &quot;{f.label}&quot;? It can&apos;t be undone.</p>
                    {problem?.where === f.key ? (
                      <p role="alert" style={errorText}>
                        {problem.message}
                      </p>
                    ) : null}
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button type="button" style={dangerSolid} disabled={busy} onClick={() => remove(f.key)}>
                        Yes, delete it
                      </button>
                      <button type="button" style={small} disabled={busy} onClick={() => setConfirming(null)}>
                        Keep it
                      </button>
                    </div>
                  </div>
                ) : (
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {f.kind === 'locked' ? null : (
                      <button
                        type="button"
                        style={small}
                        aria-label={`Change ${f.label}`}
                        onClick={() => {
                          setEditing(f.key);
                          setConfirming(null);
                          setProblem(null);
                          setDraft({ label: f.label, value: f.value, kind: f.kind });
                        }}
                      >
                        Change
                      </button>
                    )}
                    <button
                      type="button"
                      style={danger}
                      aria-label={`Delete ${f.label}`}
                      onClick={() => {
                        setConfirming(f.key);
                        setEditing(null);
                        setProblem(null);
                      }}
                    >
                      Delete
                    </button>
                  </div>
                )}
              </>
            )}
          </li>
        ))}
      </ul>

      <div style={{ ...card, background: '#FFFFFF', border: '1.5px solid #CFDCDC', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>Add a fact</h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label htmlFor="new-name" style={label}>
            Name
          </label>
          <input id="new-name" style={input} value={fresh.label} maxLength={60} placeholder="Arrival date" onChange={(e) => setFresh({ ...fresh, label: e.target.value })} />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label htmlFor="new-value" style={label}>
            The fact
          </label>
          <input id="new-value" style={input} value={fresh.value} maxLength={300} placeholder="August 10" onChange={(e) => setFresh({ ...fresh, value: e.target.value })} />
        </div>
        <KindPicker id="new-kind" value={fresh.kind} onChange={(kind) => setFresh({ ...fresh, kind })} />
        <p style={{ ...muted, margin: 0 }}>I don&apos;t store passport, visa, bank, card or government ID numbers, or passwords. If you type one, I will refuse it and save nothing.</p>
        {problem?.where === 'new' ? (
          <p role="alert" style={errorText}>
            {problem.message}
          </p>
        ) : null}
        <button type="button" style={{ ...smallInk, minHeight: 50, fontSize: 16 }} disabled={busy} onClick={add}>
          Save this fact
        </button>
      </div>
    </>
  );
}

type Settings = { firstName: string; pronoun: string; homeCity: string; homeTz: string; theirCity: string; theirTz: string; wakeTime: string; checkinTime: string };

const ZONES = ['Asia/Kolkata', 'Asia/Kathmandu', 'Asia/Dhaka', 'Asia/Karachi', 'Asia/Dubai', 'Asia/Singapore', 'Asia/Shanghai', 'Asia/Tokyo', 'Africa/Lagos', 'Africa/Nairobi', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'America/Toronto', 'America/Sao_Paulo', 'Australia/Sydney'];

export function SettingsForm({ initial, nowHere, nowThere, line }: { initial: Settings; nowHere: string; nowThere: string; line: string }) {
  const router = useRouter();
  const [v, setV] = useState<Settings>(initial);
  const [problem, setProblem] = useState('');
  const [done, setDone] = useState('');
  const [busy, start] = useTransition();
  const set = (patch: Partial<Settings>) => {
    setV({ ...v, ...patch });
    setDone('');
  };
  const preview = `Sent by ${v.firstName.trim() || 'your'}${v.firstName.trim() ? "'s" : ''} assistant while ${v.pronoun} ${v.pronoun === 'they' ? 'are' : 'is'} offline.`;
  const unchanged = JSON.stringify(v) === JSON.stringify(initial);

  const save = () =>
    start(async () => {
      const r = await saveSettingsAction(v);
      if (!r.ok) {
        setProblem(r.message);
        setDone('');
        return;
      }
      setProblem('');
      setDone(r.message);
      router.refresh();
    });

  const field = (id: string, text: string, key: keyof Settings, extra: Record<string, unknown> = {}) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <label htmlFor={id} style={label}>
        {text}
      </label>
      <input id={id} style={input} value={v[key]} onChange={(e) => set({ [key]: e.target.value } as Partial<Settings>)} {...extra} />
    </div>
  );

  return (
    <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 14 }}>
      {field('first-name', 'Your first name', 'firstName', { maxLength: 40, autoComplete: 'given-name' })}

      <fieldset style={{ border: 0, margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <legend style={{ ...label, padding: 0, marginBottom: 6 }}>How should I refer to you?</legend>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
          {['she', 'he', 'they'].map((p) => (
            <label key={p} style={{ minHeight: 48, borderRadius: 12, border: '1.5px solid #0F2A30', background: v.pronoun === p ? '#0F2A30' : '#FFFFFF', color: v.pronoun === p ? '#FFFFFF' : '#0F2A30', font: '600 16px var(--font)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, cursor: 'pointer' }}>
              <input type="radio" name="pronoun" value={p} checked={v.pronoun === p} onChange={() => set({ pronoun: p })} style={{ accentColor: '#BFE6F2' }} />
              {p}
            </label>
          ))}
        </div>
        <div style={muted}>
          Every message I write ends with: <span data-testid="line-preview">&quot;{unchanged ? line : preview}&quot;</span>
        </div>
      </fieldset>

      {field('home-city', 'Your city', 'homeCity', { maxLength: 40 })}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <label htmlFor="home-tz" style={label}>
          Your time zone
        </label>
        <input id="home-tz" style={input} list="zone-list" value={v.homeTz} onChange={(e) => set({ homeTz: e.target.value })} autoComplete="off" spellCheck={false} />
        <div style={muted}>Saved zone: it is {nowHere} there now.</div>
      </div>

      {field('their-city', 'Their city', 'theirCity', { maxLength: 40 })}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <label htmlFor="their-tz" style={label}>
          Their time zone
        </label>
        <input id="their-tz" style={input} list="zone-list" value={v.theirTz} onChange={(e) => set({ theirTz: e.target.value })} autoComplete="off" spellCheck={false} />
        <div style={muted}>Saved zone: it is {nowThere} there now.</div>
      </div>
      <datalist id="zone-list">
        {ZONES.map((z) => (
          <option key={z} value={z} />
        ))}
      </datalist>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label htmlFor="wake-time" style={label}>
            You wake up at
          </label>
          <input id="wake-time" type="time" style={input} value={v.wakeTime} onChange={(e) => set({ wakeTime: e.target.value })} />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label htmlFor="checkin-time" style={label}>
            Evening check-in at
          </label>
          <input id="checkin-time" type="time" style={input} value={v.checkinTime} onChange={(e) => set({ checkinTime: e.target.value })} />
        </div>
      </div>

      {problem ? (
        <p role="alert" style={errorText}>
          {problem}
        </p>
      ) : null}
      <p role="status" aria-live="polite" style={{ ...muted, margin: 0, minHeight: 20, color: '#0F2A30', fontWeight: 600 }}>
        {done}
      </p>
      <button type="button" style={{ ...smallInk, minHeight: 50, fontSize: 16 }} disabled={busy} onClick={save}>
        Save these settings
      </button>
    </div>
  );
}

export function DeleteEverything() {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [done, setDone] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, start] = useTransition();

  const run = () =>
    start(async () => {
      const r = await deleteEverythingAction(true);
      if (!r.ok) {
        setProblem(r.message);
        return;
      }
      setProblem('');
      setDone(r.message);
      setAsking(false);
      router.refresh();
    });

  return (
    <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <p style={{ margin: 0, fontSize: 15, lineHeight: 1.45 }}>
        This removes every job, conversation, message, fact, deadline and reminder, and everything people answered on your links. Your first name and time zones stay, so the app still opens.
      </p>
      <p style={{ ...muted, margin: 0 }}>In this simulation, &quot;Start over&quot; in the simulation bar builds the example night again afterwards.</p>
      {done ? (
        <p role="status" style={{ margin: 0, fontSize: 15, lineHeight: 1.45, fontWeight: 600 }}>
          {done}
        </p>
      ) : null}
      {problem ? (
        <p role="alert" style={errorText}>
          {problem}
        </p>
      ) : null}
      {asking ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <p style={{ margin: 0, fontSize: 16, lineHeight: 1.4, fontWeight: 700 }}>Delete everything? It can&apos;t be undone.</p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" style={dangerSolid} disabled={busy} onClick={run}>
              Yes, delete everything
            </button>
            <button type="button" style={small} disabled={busy} onClick={() => setAsking(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button type="button" style={{ ...danger, alignSelf: 'flex-start' }} onClick={() => { setAsking(true); setDone(''); }}>
          Delete everything
        </button>
      )}
    </div>
  );
}
