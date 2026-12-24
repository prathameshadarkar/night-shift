import type { Metadata } from 'next';
import { BackHeader, Screen } from '@/components/Screen';

export const metadata: Metadata = { title: 'Put it on your phone' };

const h2 = { margin: 0, fontSize: 20, lineHeight: 1.2, fontWeight: 700, letterSpacing: '-0.01em' } as const;
const card = { background: '#EEF5F5', borderRadius: 18, padding: '15px 16px', display: 'flex', flexDirection: 'column', gap: 10 } as const;
const steps = { margin: 0, paddingLeft: 22, display: 'flex', flexDirection: 'column', gap: 8, fontSize: 16, lineHeight: 1.45 } as const;
const muted = { margin: 0, fontSize: 15, lineHeight: 1.45, color: '#4C6569' } as const;

// How to put Night Shift on a phone's home screen. There is no "Install" button here on
// purpose: the phone's own browser does the installing, and a button of ours could only pretend to.
export default async function InstallPage() {
  return (
    <Screen tone="day" minHeight={760} name="install">
      <BackHeader href="/" title="Put it on your phone" />
      <div style={{ padding: '14px 16px 26px', display: 'flex', flexDirection: 'column', gap: 22 }}>
        <p style={{ margin: 0, fontSize: 16, lineHeight: 1.45, color: '#4C6569' }}>
          Night Shift can sit on your home screen like any other app. It opens full screen, with its own icon and no browser bars. Your phone&apos;s browser does the installing.
        </p>

        <div role="note" style={{ background: '#FFF6D6', borderRadius: 16, padding: '13px 15px', fontSize: 15, lineHeight: 1.45 }}>
          <strong>Not from this computer yet.</strong> A phone only installs an app from a secure web address that starts with https. Right now Night Shift runs on one computer and has no sign-in, so it must not be put on the open internet as it is. It needs a sign-in and a
          home on the web first.
        </div>

        <section aria-labelledby="android-heading" style={card}>
          <h2 id="android-heading" style={h2}>
            On Android
          </h2>
          <ol style={steps}>
            <li>Open Night Shift&apos;s address in Chrome.</li>
            <li>Tap the three dots at the top right.</li>
            <li>
              Tap <strong>Add to Home screen</strong>, then <strong>Install</strong>.
            </li>
          </ol>
          <p style={muted}>Chrome may also offer &quot;Install app&quot; by itself at the bottom of the screen.</p>
        </section>

        <section aria-labelledby="iphone-heading" style={card}>
          <h2 id="iphone-heading" style={h2}>
            On an iPhone
          </h2>
          <ol style={steps}>
            <li>Open Night Shift&apos;s address in Safari.</li>
            <li>Tap the Share button, the square with an arrow pointing up.</li>
            <li>
              Scroll down and tap <strong>Add to Home Screen</strong>, then <strong>Add</strong>.
            </li>
          </ol>
          <p style={muted}>An iPhone never offers this by itself. It is always in the Share menu.</p>
        </section>

        <section aria-labelledby="after-heading" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <h2 id="after-heading" style={h2}>
            What you get, and what you don&apos;t
          </h2>
          <ul style={{ ...steps, listStyle: 'disc' }}>
            <li>The same screens, full screen, opened from its own icon.</li>
            <li>It needs a connection. Nothing of yours is kept on the phone, so nothing works offline.</li>
            <li>It can&apos;t ring or buzz to wake you yet. Reminders show when you open it.</li>
            <li>It is not in the App Store or on Google Play.</li>
          </ul>
        </section>
      </div>
    </Screen>
  );
}
