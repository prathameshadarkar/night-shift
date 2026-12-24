import type { MetadataRoute } from 'next';

// Makes the app installable on a phone's home screen.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Night Shift',
    short_name: 'Night Shift',
    description: 'An AI agent that carries on your conversations in another time zone while you sleep.',
    start_url: '/',
    display: 'standalone',
    background_color: '#0F2A30',
    theme_color: '#0F2A30',
    icons: [{ src: '/art/moon-wave.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
  };
}
