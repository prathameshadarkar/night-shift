// Stand-ins for the two things the friend-link screens read from a web request:
// who is asking (a small saved key for each link) and the address the app is at.
// In the phone app the key is kept in the app's own storage, per link, as a cookie would be.
type Saved = { name: string; value: string; path: string };
const KEY = 'night-shift.keys';

function load(): Saved[] {
  try {
    return JSON.parse(window.localStorage.getItem(KEY) ?? '[]') as Saved[];
  } catch {
    return [];
  }
}

const store = {
  get(name: string): { name: string; value: string } | undefined {
    const at = window.location.pathname;
    const fit = load()
      .filter((c) => c.name === name && (at === c.path || at.startsWith(c.path.endsWith('/') ? c.path : `${c.path}/`) || c.path === '/'))
      .sort((a, b) => b.path.length - a.path.length)[0];
    return fit && fit.value !== '' ? { name: fit.name, value: fit.value } : undefined;
  },
  set(name: string, value: string, options: { path?: string; maxAge?: number } = {}): void {
    const path = options.path ?? '/';
    const rest = load().filter((c) => !(c.name === name && c.path === path));
    if (value !== '' && options.maxAge !== 0) rest.push({ name, value, path });
    window.localStorage.setItem(KEY, JSON.stringify(rest));
  },
  delete(name: string): void {
    window.localStorage.setItem(KEY, JSON.stringify(load().filter((c) => c.name !== name)));
  },
};

export async function cookies(): Promise<typeof store> {
  return store;
}

export async function headers(): Promise<Headers> {
  return new Headers({ host: window.location.host, 'x-forwarded-proto': window.location.protocol.replace(':', '') });
}
