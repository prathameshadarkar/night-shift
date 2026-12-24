import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/schibsted-grotesk';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Night Shift', template: '%s · Night Shift' },
  description: 'An AI agent that carries on your conversations in another time zone while you sleep, inside limits you approve before bed.',
  applicationName: 'Night Shift',
  // For "Add to Home Screen" on an iPhone: its own icon (a full square, because iOS paints
  // see-through corners black), a short title under it, and no browser bars once opened from there.
  icons: {
    icon: [
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  appleWebApp: { capable: true, title: 'Night Shift', statusBarStyle: 'black-translucent' },
  // Phones turn numbers into tap-to-call links. Nothing on these screens should be dialled by accident.
  formatDetection: { telephone: false, email: false, address: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // Let the page reach under the notch and the home bar. globals.css keeps the content clear of them.
  viewportFit: 'cover',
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
