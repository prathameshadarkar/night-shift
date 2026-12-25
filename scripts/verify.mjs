// npm run verify
// Runs every check in the order OVERNIGHT.md asks for and stops at the first failure.
// A skipped, pending or "todo" test counts as a failure.
// The full output is also saved to report/verify-output.txt.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { bin, root, toolEnv } from './env.mjs';

const reportDir = path.join(root, 'report');
const tmpDir = path.join(reportDir, 'tmp');
fs.mkdirSync(tmpDir, { recursive: true });
const logPath = path.join(reportDir, 'verify-output.txt');
const log = fs.createWriteStream(logPath);

function say(text) {
  process.stdout.write(text);
  log.write(text);
}

function run(tool, args, extraEnv = {}) {
  return new Promise((resolve) => {
    const child = spawn(bin(tool), args, { cwd: root, env: toolEnv({ CI: '1', FORCE_COLOR: '0', ...extraEnv }) });
    child.stdout.on('data', (d) => say(d.toString()));
    child.stderr.on('data', (d) => say(d.toString()));
    child.on('exit', (code, signal) => resolve(signal ? 1 : (code ?? 1)));
  });
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

// Returns a problem description, or null when the run had tests and none were skipped.
function vitestProblem(file) {
  const r = readJson(file);
  if (!r) return `no result file at ${path.relative(root, file)}`;
  const skipped = (r.numPendingTests ?? 0) + (r.numTodoTests ?? 0);
  if (skipped > 0) return `${skipped} skipped or todo test(s)`;
  if ((r.numTotalTests ?? 0) === 0) return 'no tests ran';
  return null;
}

function playwrightProblem(file) {
  const r = readJson(file);
  if (!r) return `no result file at ${path.relative(root, file)}`;
  const s = r.stats ?? {};
  if ((s.skipped ?? 0) > 0) return `${s.skipped} skipped test(s)`;
  if ((s.expected ?? 0) + (s.unexpected ?? 0) + (s.flaky ?? 0) === 0) return 'no tests ran';
  if ((s.flaky ?? 0) > 0) return `${s.flaky} flaky test(s) (passed only on retry)`;
  return null;
}

function count(file, kind) {
  const r = readJson(file);
  if (!r) return '?';
  if (kind === 'vitest') return `${r.numPassedTests} passed, ${r.numFailedTests} failed, ${(r.numPendingTests ?? 0) + (r.numTodoTests ?? 0)} skipped`;
  const s = r.stats ?? {};
  return `${s.expected ?? 0} passed, ${s.unexpected ?? 0} failed, ${s.skipped ?? 0} skipped, ${s.flaky ?? 0} flaky`;
}

const unitJson = path.join(tmpDir, 'unit.json');
const simJson = path.join(tmpDir, 'sim.json');
const flowJson = path.join(tmpDir, 'flow.json');
const a11yJson = path.join(tmpDir, 'a11y.json');
const phoneJson = path.join(tmpDir, 'phone.json');

const steps = [
  { name: '1/7 Type check', run: () => run('tsc', ['--noEmit']) },
  { name: '2/7 Lint', run: () => run('eslint', ['.', '--max-warnings', '0']) },
  {
    name: '3/7 Unit tests',
    run: () => run('vitest', ['run', '--config', 'vitest.config.mts', '--reporter=default', '--reporter=json', `--outputFile.json=${unitJson}`]),
    after: () => vitestProblem(unitJson),
    summary: () => count(unitJson, 'vitest'),
  },
  {
    name: '4/7 Simulated conversations',
    run: () => run('vitest', ['run', '--config', 'vitest.sim.config.mts', '--reporter=default', '--reporter=json', `--outputFile.json=${simJson}`]),
    after: () => vitestProblem(simJson),
    summary: () => count(simJson, 'vitest'),
  },
  {
    name: '5/7 Browser tests',
    run: async () => {
      const installed = await run('playwright', ['install', 'chromium', 'webkit']);
      if (installed !== 0) return installed;
      const web = await run('playwright', ['test', '--project=flow', '--project=android', '--project=ios', '--forbid-only'], { PLAYWRIGHT_JSON_OUTPUT_NAME: flowJson });
      if (web !== 0) return web;
      // The phone app: the build that runs with no server, used by touch on the Android profile.
      return run('playwright', ['test', '--config', 'playwright.phone.config.ts', '--project=android', '--forbid-only'], { PLAYWRIGHT_JSON_OUTPUT_NAME: phoneJson });
    },
    after: () => playwrightProblem(flowJson) ?? playwrightProblem(phoneJson),
    summary: () => `${count(flowJson, 'playwright')}; phone app: ${count(phoneJson, 'playwright')}`,
  },
  {
    name: '6/7 Accessibility checks on every screen',
    run: () => run('playwright', ['test', '--project=a11y', '--forbid-only'], { PLAYWRIGHT_JSON_OUTPUT_NAME: a11yJson }),
    after: () => playwrightProblem(a11yJson),
    summary: () => count(a11yJson, 'playwright'),
  },
  {
    name: '7/7 Production build',
    run: async () => {
      const web = await run('next', ['build']);
      if (web !== 0) return web;
      // And the phone app's files, the ones the Android app is made from.
      return run('vite', ['build', '--config', 'phone/vite.config.ts']);
    },
  },
];

const started = Date.now();
say(`npm run verify, started ${new Date().toISOString()}\n`);
const lines = [];
let exitCode = 0;

for (const step of steps) {
  for (const f of [unitJson, simJson, flowJson, a11yJson, phoneJson]) {
    // A stale result file from an earlier run must never be mistaken for this run's result.
    if (step.name.startsWith('1/7') && fs.existsSync(f)) fs.rmSync(f);
  }
  say(`\n=== ${step.name} ===\n`);
  const t0 = Date.now();
  let code = await step.run();
  let problem = null;
  if (code === 0 && step.after) {
    problem = step.after();
    if (problem) code = 1;
  }
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  const detail = step.summary ? ` (${step.summary()})` : '';
  if (code !== 0) {
    lines.push(`FAIL  ${step.name}${detail}${problem ? `: ${problem}` : ''}  [${secs}s]`);
    say(`\nFAILED: ${step.name}${problem ? `: ${problem}` : ''}\n`);
    exitCode = 1;
    break;
  }
  lines.push(`ok    ${step.name}${detail}  [${secs}s]`);
}

say('\n=== Summary ===\n');
for (const l of lines) say(l + '\n');
if (exitCode === 0 && lines.length !== steps.length) exitCode = 1;
say(`\nTotal time: ${((Date.now() - started) / 1000).toFixed(0)}s\n`);
say(`verify exit code: ${exitCode}\n`);
log.end(() => process.exit(exitCode));
