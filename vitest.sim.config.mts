import path from 'node:path';
import { defineConfig } from 'vitest/config';

// The simulated conversations: the 120-conversation test set and the other
// scripted test sets, run through the real agent loop on the test clock.
export default defineConfig({
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  test: {
    include: ['tests/sim/**/*.test.ts'],
    environment: 'node',
    passWithNoTests: false,
    allowOnly: false,
    fileParallelism: false,
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
});
