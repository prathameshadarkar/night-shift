'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from 'react';
import type { HandoffTile } from '@/server/views';
import { makePlanAction, prepareAction } from '../actions';

type Question = { id: string; text: string; yes: string; no: string };

// Dictation uses the browser's own speech recognition where it exists. Where it doesn't, the button says so.
type Recognition = { lang: string; interimResults: boolean; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onend: (() => void) | null; onerror: (() => void) | null; start: () => void; stop: () => void };
type SpeechWindow = { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };

function speechCtor(): (new () => Recognition) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as SpeechWindow;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const noSubscribe = () => () => {};

export function HandoffForm({ tiles, initialGoal, initialPlaybook, deadlineId }: { tiles: HandoffTile[]; initialGoal: string; initialPlaybook: string | null; deadlineId: string | null }) {
  const router = useRouter();
  const [goal, setGoal] = useState(initialGoal);
  const [picked, setPicked] = useState<string | null>(initialPlaybook);
  const [guessed, setGuessed] = useState<string | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const [answers, setAnswers] = useState<Record<string, 'yes' | 'no'>>({});
  const [error, setError] = useState('');
  const [listening, setListening] = useState(false);
  const [busy, start] = useTransition();
  const canSpeak = useSyncExternalStore(
    noSubscribe,
    () => speechCtor() !== null,
    () => false,
  );
  const recognition = useRef<Recognition | null>(null);
  const latest = useRef(0);

  // Ask the app whether there is one thing it needs first. Runs a moment after typing stops.
  useEffect(() => {
    const ticket = ++latest.current;
    const timer = setTimeout(
      async () => {
        const r = await prepareAction(goal, picked);
        if (ticket !== latest.current) return;
        setGuessed(r.playbookId);
        setQuestion(r.question);
      },
      goal === initialGoal ? 0 : 350,
    );
    return () => clearTimeout(timer);
  }, [goal, picked, initialGoal]);

  const selected = picked ?? guessed;
  const unbuilt = tiles.filter((t) => !t.built);

  const speak = () => {
    const Ctor = speechCtor();
    if (!Ctor) return;
    if (listening) {
      recognition.current?.stop();
      return;
    }
    const r = new Ctor();
    r.lang = 'en-US';
    r.interimResults = false;
    r.onresult = (e) => {
      const said = Array.from(e.results)
        .map((x) => x[0].transcript)
        .join(' ')
        .trim();
      if (said) setGoal((g) => (g ? `${g} ${said}` : said));
    };
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    recognition.current = r;
    setListening(true);
    r.start();
  };

  const submit = () =>
    start(async () => {
      const full: Record<string, 'yes' | 'no'> = { ...answers };
      if (question && !full[question.id]) full[question.id] = 'yes';
      const r = await makePlanAction({ goal, playbookId: selected, answers: full, deadlineId });
      if (r.ok && r.go) router.push(r.go);
      else if (!r.ok) setError(r.error);
    });

  const answer = question ? (answers[question.id] ?? 'yes') : 'yes';

  return (
    <>
      <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div className="on-light" style={{ background: '#FFFFFF', color: '#0F2A30', borderRadius: 18, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label htmlFor="ask" style={{ fontSize: 14, fontWeight: 600, color: '#4C6569' }}>
            Say it or type it
          </label>
          <textarea
            id="ask"
            rows={4}
            value={goal}
            maxLength={2000}
            onChange={(e) => {
              setGoal(e.target.value);
              setError('');
            }}
            placeholder="Ask the registrar if I can submit my final transcript on Monday."
            style={{ border: 0, padding: 0, resize: 'none', background: 'transparent', color: '#0F2A30', font: "500 19px/1.4 var(--font)", width: '100%' }}
          />
          <button
            type="button"
            onClick={speak}
            disabled={!canSpeak}
            aria-pressed={listening}
            aria-label={canSpeak ? (listening ? 'Stop listening' : 'Speak instead') : 'Speak instead (this browser cannot take dictation)'}
            title={canSpeak ? undefined : 'This browser cannot take dictation. Type instead.'}
            style={{ alignSelf: 'flex-end', width: 48, height: 48, border: 0, borderRadius: 24, background: listening ? '#A33A1B' : '#0F2A30', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: canSpeak ? 1 : 0.55 }}
          >
            <svg aria-hidden="true" width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <rect x="8" y="2" width="6" height="11" rx="3" />
              <path d="M4.5 10.5a6.5 6.5 0 0 0 13 0M11 17v3" />
            </svg>
          </button>
        </div>

        <div role="group" aria-label="What is this about?" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '14px 10px' }}>
          {tiles.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={selected === t.id}
              disabled={!t.built}
              onClick={() => setPicked(t.id)}
              style={{ border: 0, padding: 0, background: 'transparent', color: '#F2F7F5', font: '600 13px/1.2 var(--font)', display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'center', opacity: t.built ? 1 : 0.5 }}
            >
              <img
                src={`/art/${t.tile}.svg`}
                alt=""
                width={82}
                height={62}
                style={{ display: 'block', width: '100%', maxWidth: 82, height: 62, objectFit: 'cover', borderRadius: 14, outline: selected === t.id ? '3px solid #BFE6F2' : 'none', outlineOffset: 2 }}
              />
              <span>{t.name}</span>
            </button>
          ))}
        </div>
        {unbuilt.length > 0 ? <p style={{ fontSize: 14, lineHeight: 1.4, color: '#A9C3C4' }}>The faded ones are not built yet: {unbuilt.map((t) => t.name).join(', ')}.</p> : null}

        {question ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>One thing I need first</h2>
            <p id="first-question" style={{ margin: 0, fontSize: 16, lineHeight: 1.45, color: '#C6D8D8' }}>
              {question.text}
            </p>
            <div role="group" aria-labelledby="first-question" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
              {(['yes', 'no'] as const).map((v) => {
                const on = answer === v;
                return (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setAnswers({ ...answers, [question.id]: v })}
                    style={{ minHeight: 48, borderRadius: 14, border: '1.5px solid #BFE6F2', font: '600 16px var(--font)', background: on ? '#BFE6F2' : 'transparent', color: on ? '#0F2A30' : '#F2F7F5' }}
                  >
                    {v === 'yes' ? question.yes : question.no}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>

      <div style={{ marginTop: 'auto', padding: '0 16px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        {error ? (
          <p role="alert" className="field-error">
            {error}
          </p>
        ) : null}
        <button type="button" className="btn btn-sky" onClick={submit} disabled={busy}>
          {busy ? 'Making a plan…' : 'Make a plan'}
        </button>
      </div>
    </>
  );
}
