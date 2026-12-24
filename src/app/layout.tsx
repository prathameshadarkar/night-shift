import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/schibsted-grotesk';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Night Shift', template: '%s · Night Shift' },
  description: 'An AI agent that carries on your conversations in another time zone while you sleep, inside limits you approve before bed.',
  applicationName: 'Night Shift',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0F2A30',
};

// Every page reads the local database, so nothing is rendered at build time.
export const dynamic = 'force-dynamic';

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
