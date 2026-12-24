import type { MetadataRoute } from 'next';

// Makes the app installable on a phone's home screen.
// Android (Chrome) offers "Install app" when it finds a name, a start address, a standalone
// display mode and PNG icons of 192 and 512 pixels. An iPhone uses the tags in layout.tsx.
// The icons are drawn from the design's artwork by scripts/make-icons.mjs.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Night Shift',
    short_name: 'Night Shift',
    description: 'An AI agent that carries on your conversations in another time zone while you sleep.',
    lang: 'en',
    // Always the front door. Never a job, a conversation or a friend-link address.
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#0F2A30',
    theme_color: '#0F2A30',
    categories: ['productivity', 'education'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      // A phone may cut this one to a circle or a rounded square, so its drawing sits inside the middle.
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
