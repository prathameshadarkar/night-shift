'use client';

// Demo night. The page plays back a recording of a real run of the agent loop:
// the feed, the plan ticks and the limits all come from that run. Changing a limit
// asks the server to run the night again with it.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { formatTime } from '@/core/time';
import { DEMO_MINUTES, DEMO_START, type DemoEvent, type Recording, type ScenarioId, type ScenarioInfo } from '@/server/demo/scenarios';

const START_MS = Date.parse(DEMO_START);
/** The designed opening view: part-way through the night, at 1:35 AM in Mumbai. */
const OPENING_MINUTE = 245;
/** 4.75 minutes of the night every half second: the whole night in 60 seconds. */
const STEP_MINUTES = 4.75;
const STEP_MS = 500;

const LOOK: Record<DemoEvent['tone'], { bg: string; ink: string; soft: string }> = {
  me: { bg: '#24505A', ink: '#F2F7F5', soft: '#C6D8D8' },
  them: { bg: '#BFE6F2', ink: '#0F2A30', soft: '#0F2A30' },
  ai: { bg: '#FFFFFF', ink: '#0F2A30', soft: '#4C6569' },
  stop: { bg: '#FF9B7D', ink: '#0F2A30', soft: '#0F2A30' },
  done: { bg: '#FFF6D6', ink: '#0F2A30', soft: '#4C6569' },
};

function clock(minute: number, tz: string): string {
  return formatTime(new Date(START_MS + Math.floor(minute) * 60_000), tz);
}

function watchMotion(onChange: () => void): () => void {
  const query = window.matchMedia('(prefers-reduced-motion: reduce)');
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

const h2 = { margin: 0, fontSize: 20, fontWeight: 700 } as const;

export function DemoNight({ scenarios, initial }: { scenarios: ScenarioInfo[]; initial: Recording }) {
  const [rec, setRec] = useState(initial);
  const [picked, setPicked] = useState<ScenarioId>(initial.scenario);
  const [minute, setMinute] = useState(OPENING_MINUTE);
  const [touched, setTouched] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const at = useRef(OPENING_MINUTE);
  const ticket = useRef(0);
  const reduced = useSyncExternalStore(
    watchMotion,
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    () => false,
  );

  // With reduced motion nothing moves by itself: the whole night is shown, and the slider and the button step through it.
  const whole = reduced && !touched;
  const now = whole ? DEMO_MINUTES : minute;

  const moveTo = (m: number) => {
    at.current = m;
    setMinute(m);
    setTouched(true);
  };

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      const next = Math.min(DEMO_MINUTES, at.current + STEP_MINUTES);
      at.current = next;
      setMinute(next);
      if (next >= DEMO_MINUTES) setPlaying(false);
    }, STEP_MS);
    return () => window.clearInterval(id);
  }, [playing]);

  const press = () => {
    const current = whole ? DEMO_MINUTES : at.current;
    if (reduced) {
      const next = current >= DEMO_MINUTES ? 0 : (rec.events.find((e) => e.atMinute > current)?.atMinute ?? DEMO_MINUTES);
      moveTo(next);
      return;
    }
    if (playing) {
      setPlaying(false);
      return;
    }
    if (current >= DEMO_MINUTES) moveTo(0);
    setTouched(true);
    setPlaying(true);
  };

  const load = async (scenario: ScenarioId, on: string[] | null) => {
    const mine = ++ticket.current;
    setBusy(true);
    setProblem('');
    setPlaying(false);
    try {
      const query = new URLSearchParams({ scenario });
      if (on) query.set('on', on.join(','));
      const response = await fetch(`/api/demo/night?${query.toString()}`, { cache: 'no-store' });
      const data = (await response.json()) as Recording | { error?: string };
      if (mine !== ticket.current) return;
      if (!response.ok || !('events' in data)) {
        setProblem(('error' in data && data.error) || 'The demo could not play that night. Try again.');
        setPicked(rec.scenario);
        return;
      }
      setRec(data);
      setPicked(data.scenario);
    } catch {
      if (mine === ticket.current) {
        setProblem('The demo could not reach the server. Try again.');
        setPicked(rec.scenario);
      }
    } finally {
      if (mine === ticket.current) setBusy(false);
    }
  };

  const pick = (id: ScenarioId) => {
    if (id === rec.scenario && !busy) return;
    setPicked(id);
    void load(id, null);
  };

  const flip = (id: string) => {
    const on = rec.limitsOn.includes(id) ? rec.limitsOn.filter((x) => x !== id) : [...rec.limitsOn, id];
    void load(rec.scenario, on);
  };

  const sky = now < 450 ? '#BFE6F2' : now < 520 ? '#F6C3A8' : '#8FB4C6';
  const ground = now < 500 ? '#0B2025' : '#2C5F6B';
  const newYork = clock(now, 'America/New_York');
  const mumbai = clock(now, 'Asia/Kolkata');
  const label = reduced ? (now >= DEMO_MINUTES ? 'Start again' : 'Next step') : playing ? 'Pause' : now >= DEMO_MINUTES ? 'Replay' : 'Play';
  const feed = rec.events.filter((e) => e.atMinute <= now);
  const info = scenarios.find((s) => s.id === rec.scenario);

  return (
    <main data-screen="demo" style={{ boxSizing: 'border-box', minHeight: 'max(1070px, 100dvh)', background: '#0F2A30', color: '#F2F7F5' }}>
      <div
        className="on-light"
        style={{ background: sky, color: '#0F2A30', position: 'relative', overflow: 'hidden', padding: '28px clamp(16px, 4vw, 56px) 170px', display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px 20px' }}
      >
        <img src="/art/strip.svg" alt="The New York skyline and a bridge" style={{ display: 'block', position: 'absolute', left: 0, bottom: 0, width: '100%', maxWidth: 'none', height: 150, objectFit: 'cover', objectPosition: '60% 100%' }} />
        <div style={{ flex: '1 1 420px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 17, fontWeight: 700 }}>Night Shift demo</div>
          <h1 style={{ margin: 0, fontSize: 46, lineHeight: 1.04, fontWeight: 700, letterSpacing: '-0.03em', maxWidth: 900 }}>Watch an AI agent work the night shift</h1>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: 16, fontWeight: 600 }}>New York</div>
          <div data-testid="ny-clock" style={{ fontSize: 54, lineHeight: 1.05, fontWeight: 700, letterSpacing: '-0.03em' }}>
            {newYork}
          </div>
        </div>
      </div>

      <div style={{ background: ground, padding: '18px clamp(16px, 4vw, 56px)', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '16px 24px' }}>
        <button type="button" onClick={press} data-testid="play" style={{ minWidth: 128, minHeight: 52, border: 0, borderRadius: 14, background: '#FFF6D6', color: '#0F2A30', font: '700 17px var(--font)' }}>
          {label}
        </button>
        <div style={{ flex: '1 1 300px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <label htmlFor="scrub" style={{ fontSize: 14, color: '#D9E6E6' }}>
            Drag through the night
          </label>
          <input
            id="scrub"
            type="range"
            min={0}
            max={DEMO_MINUTES}
            step={1}
            value={Math.round(now)}
            aria-valuetext={`${mumbai} in Mumbai`}
            onChange={(e) => {
              setPlaying(false);
              moveTo(Number(e.target.value));
            }}
            style={{ width: '100%', height: 28, margin: 0, accentColor: '#BFE6F2' }}
          />
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: 16, fontWeight: 600 }}>Mumbai</div>
          <div data-testid="mumbai-clock" style={{ fontSize: 38, lineHeight: 1.05, fontWeight: 700, letterSpacing: '-0.02em' }}>
            {mumbai}
          </div>
        </div>
      </div>

      <div style={{ padding: '28px clamp(16px, 4vw, 56px) 40px', display: 'flex', flexWrap: 'wrap', gap: 28 }}>
        <div style={{ flex: '1 1 250px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h2 id="pick-heading" style={h2}>
            Pick a problem
          </h2>
          <div role="group" aria-labelledby="pick-heading" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {scenarios.map((s) => {
              const on = s.id === picked;
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => pick(s.id)}
                  style={{ textAlign: 'left', minHeight: 72, padding: '14px 16px', borderRadius: 16, border: `1.5px solid ${on ? '#BFE6F2' : '#6F9196'}`, background: on ? '#BFE6F2' : 'transparent', color: on ? '#0F2A30' : '#F2F7F5', font: '500 15px/1.4 var(--font)' }}
                >
                  <strong style={{ display: 'block', fontSize: 17 }}>{s.name}</strong>
                  {s.ask}
                </button>
              );
            })}
          </div>
        </div>

        <div style={{ flex: '999 1 460px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 id="feed-heading" style={h2}>
            What happens
          </h2>
          <div role="log" aria-live="polite" aria-labelledby="feed-heading" aria-busy={busy} data-testid="feed" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {feed.length === 0 ? <p style={{ margin: 0, fontSize: 16, lineHeight: 1.42, color: '#A9C3C4' }}>Nothing has happened yet. It is 9:30 PM in Mumbai and she is about to hand this off.</p> : null}
            {feed.map((e, i) => {
              const look = LOOK[e.tone];
              return (
                <div key={`${rec.scenario}-${rec.limitsOn.join('-')}-${i}`} data-event={e.tone} style={{ display: 'grid', gridTemplateColumns: '78px minmax(0, 1fr)', gap: 14, alignItems: 'start' }}>
                  <span style={{ paddingTop: 13, fontSize: 14, color: '#A9C3C4' }}>{clock(e.atMinute, 'Asia/Kolkata')}</span>
                  <div className={e.tone === 'me' ? undefined : 'on-light'} style={{ borderRadius: 16, padding: '12px 16px', background: look.bg, color: look.ink, fontSize: 16, lineHeight: 1.42, overflowWrap: 'anywhere' }}>
                    <strong style={{ display: 'block', fontSize: 14 }}>{e.who}</strong>
                    {e.text}
                    {e.said ? (
                      <span data-said style={{ display: 'block', marginTop: 6, fontSize: 15, lineHeight: 1.4, color: look.soft }}>
                        Sent: &ldquo;{e.said}&rdquo;
                      </span>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
          <p style={{ margin: '4px 0 0', fontSize: 14, lineHeight: 1.45, color: '#A9C3C4' }}>The assistant&apos;s lines are its own log of the night, written for Asha, so &ldquo;you&rdquo; means her.</p>
        </div>

        <div style={{ flex: '1 1 230px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <img src="/art/moon-letter.svg" alt="The moon assistant" width={68} height={74} style={{ display: 'block', width: 68, height: 74, flex: 'none' }} />
            <h2 style={{ ...h2, lineHeight: 1.2 }}>The agent&apos;s plan</h2>
          </div>
          <ul data-testid="plan" style={{ listStyle: 'none', padding: 0, margin: '0 0 14px', display: 'flex', flexDirection: 'column', gap: 9 }}>
            {rec.plan.map((p, i) => {
              const reached = p.atMinute !== null && p.atMinute <= now;
              const dropped = p.droppedAtMinute !== null && p.droppedAtMinute <= now;
              return (
                <li key={`${rec.scenario}-${i}`} data-plan={dropped ? 'dropped' : reached ? 'reached' : 'waiting'} style={{ display: 'flex', gap: 10, fontSize: 15, lineHeight: 1.4, color: reached ? '#F2F7F5' : '#A9C3C4', marginLeft: p.branch ? 14 : 0 }}>
                  <span aria-hidden="true" style={{ flex: 'none', width: 18, height: 18, borderRadius: 9, boxSizing: 'border-box', border: `2px solid ${reached ? '#BFE6F2' : '#6F9196'}`, background: reached ? '#BFE6F2' : 'transparent', marginTop: 1 }} />
                  <span>
                    <span style={dropped ? { textDecoration: 'line-through' } : undefined}>{p.label}</span>
                    <span className="sr-only">{dropped ? ' (dropped from the plan)' : reached ? ' (reached)' : ' (not reached)'}</span>
                    {dropped ? <span aria-hidden="true"> · dropped</span> : null}
                  </span>
                </li>
              );
            })}
          </ul>

          <h2 style={h2}>Limits set before bed</h2>
          <div data-testid="limits" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {rec.limits.map((l) => (
              <div key={l.k} style={{ borderTop: '1px solid #3E666E', paddingTop: 10, fontSize: 15, lineHeight: 1.42 }}>
                <span style={{ display: 'block', color: '#A9C3C4' }}>{l.k}</span>
                <strong style={{ fontWeight: 600 }}>{l.v}</strong>
              </div>
            ))}
          </div>

          <div style={{ borderTop: '1px solid #3E666E', marginTop: 4, paddingTop: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h2 id="set-heading" style={h2}>
              Set the limits yourself
            </h2>
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.45, color: '#A9C3C4' }}>Switch one and the same night is run again with your limits.</p>
            <div role="group" aria-labelledby="set-heading" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {(info?.switches ?? []).map((s) => (
                <button key={s.id} type="button" className="chip" aria-pressed={rec.limitsOn.includes(s.id)} disabled={busy} onClick={() => flip(s.id)} style={{ textAlign: 'left', padding: '10px 14px', lineHeight: 1.3 }}>
                  {s.label}
                </button>
              ))}
            </div>
            <p aria-live="polite" data-testid="demo-status" style={{ margin: 0, minHeight: 20, fontSize: 14, lineHeight: 1.45, color: '#C6D8D8' }}>
              {busy ? 'Running the night with these limits…' : ''}
            </p>
            {problem ? (
              <p role="alert" className="field-error">
                {problem}
              </p>
            ) : null}
          </div>

          <p style={{ margin: '8px 0 0', fontSize: 14, lineHeight: 1.45, color: '#A9C3C4' }}>Demo with invented people and details. No email is sent.</p>
          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.45, color: '#A9C3C4' }}>The AI in this demo is a scripted stand-in that follows keyword rules. The real model has not been tested yet.</p>
        </div>
      </div>
    </main>
  );
}
