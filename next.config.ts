import type { NextConfig } from 'next';

const config: NextConfig = {
  // The browser tests build into their own folder so they never collide with `npm run build`.
  distDir: process.env.NIGHT_SHIFT_DIST_DIR || '.next',
  // PGlite ships WebAssembly and must be loaded by Node itself, not bundled.
  serverExternalPackages: ['@electric-sql/pglite'],
  devIndicators: false,
  poweredByHeader: false,
};

export default config;
