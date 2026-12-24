import type { NextConfig } from 'next';

const config: NextConfig = {
  // The browser tests build into their own folder so they never collide with `npm run build`.
  distDir: process.env.NIGHT_SHIFT_DIST_DIR || '.next',
  // PGlite ships WebAssembly and must be loaded by Node itself, not bundled.
  serverExternalPackages: ['@electric-sql/pglite'],
  devIndicators: false,
  // Side-by-side working builds (NIGHT_SHIFT_E2E=<name>) skip the type check so one unfinished file
  // elsewhere can't block them. `npm run verify` and `npm run build` never set it, so they stay strict.
  typescript: { ignoreBuildErrors: !!process.env.NIGHT_SHIFT_E2E },
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          // Link addresses are secrets. Never pass them on to another site.
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Permissions-Policy', value: 'camera=(), geolocation=(), microphone=(self)' },
        ],
      },
      { source: '/l/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
    ];
  },
};

export default config;
