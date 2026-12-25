// Builds the phone app: every screen, the agent, the checker and the database packed into
// one folder of plain files (phone/dist) that the Android app shows with no server behind it.
//
// The screens and the engine are the same files the web app uses, in src/. This build only
// swaps what a phone does not have: Next's server (phone/src/runtime and phone/src/shims) and
// three Node features (files, paths, hashing). The real-AI adapter is left out altogether.
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const here = import.meta.dirname;
const project = path.resolve(here, '..');
const src = path.join(project, 'src');
const shim = (name: string) => path.join(here, 'src', 'shims', name);

const directive = (code: string, name: string) => new RegExp(`^(?:\\s|//[^\\n]*\\n|/\\*[\\s\\S]*?\\*/)*(['"])${name}\\1`).test(code);
const exported = (code: string) => [...code.matchAll(/^export\s+(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]);

/**
 * Parts of a screen that react to taps and typing say so with "use client" at the top of
 * their file. Mark what they export, so the screen builder leaves them for React to run.
 */
function markInteractiveParts(): Plugin {
  return {
    name: 'night-shift:mark-interactive-parts',
    enforce: 'pre',
    transform(code, id) {
      if (!id.startsWith(src) || !/\.tsx?$/.test(id) || !directive(code, 'use client')) return null;
      const names = [...exported(code), ...[...code.matchAll(/^export\s+const\s+([A-Z][\w$]*)\s*=/gm)].map((m) => m[1])];
      if (names.length === 0) return null;
      return { code: `${code}\n;[${names.join(', ')}].forEach((part) => { if (typeof part === 'function') part.$$client = true; });\n`, map: null };
    },
  };
}

/**
 * Files marked "use server" hold what happens when something is changed. On the web a tap
 * sends the change to the server. Here the same function runs in the app, and the screen is
 * shown again afterwards.
 */
function runChangesInApp(): Plugin {
  const wrapper = path.join(here, 'src', 'runtime', 'actions.ts');
  return {
    name: 'night-shift:run-changes-in-app',
    enforce: 'pre',
    transform(code, id) {
      if (!id.startsWith(src) || !/\.tsx?$/.test(id) || !directive(code, 'use server')) return null;
      const names = exported(code);
      if (names.length === 0) return null;
      return { code: `import { wrapAction as __inApp } from ${JSON.stringify(wrapper)};\n${code}\n;${names.map((n) => `${n} = __inApp(${n});`).join(' ')}\n`, map: null };
    },
  };
}

export default defineConfig({
  root: here,
  base: '/',
  publicDir: path.join(project, 'public'),
  plugins: [markInteractiveParts(), runChangesInApp(), react()],
  resolve: {
    alias: [
      // The real-AI adapter and its library stay out of the phone app.
      { find: /^@\/adapters\/model\/claude$/, replacement: shim('claude-stub.ts') },
      { find: /^\.\/claude$/, replacement: shim('claude-stub.ts') },
      { find: /^next\/link$/, replacement: shim('next-link.tsx') },
      { find: /^next\/navigation$/, replacement: shim('next-navigation.ts') },
      { find: /^next\/cache$/, replacement: shim('next-cache.ts') },
      { find: /^next\/headers$/, replacement: shim('next-headers.ts') },
      { find: /^next\/server$/, replacement: shim('next-server.ts') },
      { find: /^node:fs$/, replacement: shim('node-fs.ts') },
      { find: /^node:path$/, replacement: shim('node-path.ts') },
      { find: /^node:crypto$/, replacement: shim('node-crypto.ts') },
      { find: /^@\//, replacement: `${src}/` },
    ],
  },
  define: {
    // The database lives in the app's own storage on the phone. No key, so the scripted stand-in runs.
    'process.env.NIGHT_SHIFT_DATA_DIR': JSON.stringify('idb://night-shift'),
    'process.env.NIGHT_SHIFT_API_KEY': 'undefined',
    'process.env.NIGHT_SHIFT_MODEL': 'undefined',
    'process.env.NIGHT_SHIFT_TEST_CONTROLS': 'undefined',
    'process.env.NIGHT_SHIFT_PHONE': JSON.stringify('1'),
    'process.env': '{}',
    // Set in index.html: the "folder" the bundled files are named from.
    'process.cwd': '__nightShiftRoot',
  },
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
  build: {
    outDir: path.join(here, 'dist'),
    emptyOutDir: true,
    // Keep "async" functions as they are written: the screen builder waits for them.
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 4000,
  },
  preview: { host: '127.0.0.1', strictPort: true },
});
