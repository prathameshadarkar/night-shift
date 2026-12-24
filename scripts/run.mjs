// Runs one tool from node_modules with the project environment.
// Usage: node scripts/run.mjs <tool> [args...]
import { spawn } from 'node:child_process';
import { bin, root, toolEnv } from './env.mjs';

const [tool, ...args] = process.argv.slice(2);
if (!tool) {
  console.error('Usage: node scripts/run.mjs <tool> [args...]');
  process.exit(2);
}

const child = spawn(bin(tool), args, { cwd: root, env: toolEnv(), stdio: 'inherit' });
child.on('exit', (code, signal) => process.exit(signal ? 1 : (code ?? 1)));
