// Shared environment for every npm script.
// Everything the tools download or cache stays inside this project folder.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function toolEnv(extra = {}) {
  return {
    ...process.env,
    NEXT_TELEMETRY_DISABLED: '1',
    PLAYWRIGHT_BROWSERS_PATH: path.join(root, '.cache', 'ms-playwright'),
    npm_config_cache: path.join(root, '.cache', 'npm'),
    npm_config_update_notifier: 'false',
    ...extra,
  };
}

export function bin(name) {
  return path.join(root, 'node_modules', '.bin', name);
}
