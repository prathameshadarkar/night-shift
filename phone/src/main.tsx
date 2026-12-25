// The phone app. One page that holds every screen, the agent, the safety checker and the
// database. Nothing is fetched from anywhere and nothing is sent anywhere.
import '@fontsource-variable/schibsted-grotesk';
import '@/app/globals.css';
import { Component, StrictMode, useSyncExternalStore, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { answerInApp } from './runtime/fetch';
import { router } from './runtime/router';

const centre = { minHeight: '100dvh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 14, padding: 28, textAlign: 'center', color: '#F2F7F5', background: '#0F2A30' } as const;

function Waiting() {
  return (
    <main style={centre} aria-busy="true">
      <img src="/art/moon-wave.svg" alt="" width={96} height={104} />
      <h1 style={{ margin: 0, fontSize: 24, lineHeight: 1.2 }}>Setting up the example night</h1>
      <p style={{ margin: 0, fontSize: 16, lineHeight: 1.45, color: '#C6D8D8', maxWidth: 300 }}>The first time takes a few seconds. Everything stays on this phone.</p>
    </main>
  );
}

/** Leave the broken screen behind and load the app afresh at its front door. */
function startAgain() {
  window.history.replaceState(null, '', '/');
  window.location.reload();
}

function Problem({ what }: { what: string }) {
  return (
    <main style={centre} role="alert">
      <h1 style={{ margin: 0, fontSize: 24, lineHeight: 1.2 }}>Something went wrong</h1>
      <p style={{ margin: 0, fontSize: 16, lineHeight: 1.45, color: '#C6D8D8', maxWidth: 320 }}>{what}</p>
      <button type="button" className="btn btn-sky" style={{ padding: '0 22px' }} onClick={startAgain}>
        Go back to the start
      </button>
    </main>
  );
}

class Guard extends Component<{ children: ReactNode }, { what: string | null }> {
  state = { what: null as string | null };
  static getDerivedStateFromError(error: unknown) {
    return { what: error instanceof Error ? error.message : String(error) };
  }
  render() {
    return this.state.what ? <Problem what={this.state.what} /> : this.props.children;
  }
}

function App() {
  const showing = useSyncExternalStore(router.subscribe, router.get);
  if (showing.problem) return <Problem what={showing.problem} />;
  if (!showing.screen) return <Waiting />;
  return <Guard>{showing.screen}</Guard>;
}

answerInApp();
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
router.start();
