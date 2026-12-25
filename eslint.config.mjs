import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores(['phone/dist/**', 'android/**', '.next/**', '.next-*/**', '.cache/**', '.data/**', 'node_modules/**', 'design/**', 'report/**', 'test-results/**', 'test-results-*/**', 'playwright-report/**', 'next-env.d.ts']),
  {
    rules: {
      // The art is local SVG, drawn at fixed sizes. next/image adds nothing for it.
      '@next/next/no-img-element': 'off',
    },
  },
]);
