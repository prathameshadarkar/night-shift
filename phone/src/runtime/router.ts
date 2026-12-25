// Which screen is showing. In the phone app every screen lives inside one page, so moving
// between them is done here: match the address to a screen, build it, and show it.
import { createElement, type ComponentType, type ReactNode } from 'react';
import NotFound from '@/app/not-found';
import { matchSegments, mostSpecificFirst, segmentsOf } from './match';
import { resolveTree } from './resolve';
import { NotFoundSignal, RedirectSignal } from './signals';

type PageModule = {
  default: ComponentType<{ params: Promise<Record<string, string>>; searchParams: Promise<Record<string, string>> }>;
  metadata?: { title?: unknown };
  generateMetadata?: () => Promise<{ title?: unknown }>;
};

const modules = import.meta.glob('../../../src/app/**/page.tsx', { eager: true }) as Record<string, PageModule>;

const routes = mostSpecificFirst(Object.entries(modules).map(([file, module]) => ({ pattern: segmentsOf(file, 'page.tsx'), module })));

export type Showing = { url: string; screen: ReactNode | null; problem: string | null; busy: boolean };

let showing: Showing = { url: '', screen: null, problem: null, busy: true };
const listeners = new Set<() => void>();
let turn = 0;

function set(next: Partial<Showing>): void {
  showing = { ...showing, ...next };
  for (const l of listeners) l();
}

const here = () => window.location.pathname + window.location.search;

async function titleOf(module: PageModule): Promise<string> {
  const title = module.metadata?.title ?? (module.generateMetadata ? (await module.generateMetadata().catch(() => ({ title: undefined }))).title : undefined);
  return typeof title === 'string' && title ? `${title} · Night Shift` : 'Night Shift';
}

async function show(url: string): Promise<void> {
  const mine = ++turn;
  set({ busy: true });
  let target = url;
  // A screen may send the reader on to another one. Follow it, but never in circles.
  for (let hop = 0; hop < 8; hop++) {
    const u = new URL(target, window.location.origin);
    const match = routes.map((r) => ({ r, params: matchSegments(r.pattern, u.pathname) })).find((m) => m.params);
    try {
      let screen: ReactNode;
      let title = 'Night Shift';
      if (!match) screen = await resolveTree(createElement(NotFound));
      else {
        const props = { params: Promise.resolve(match.params!), searchParams: Promise.resolve(Object.fromEntries(u.searchParams)) };
        screen = await resolveTree(createElement(match.r.module.default, props));
        title = await titleOf(match.r.module);
      }
      if (mine !== turn) return;
      if (target !== here()) window.history.replaceState(null, '', target);
      document.title = title;
      set({ url: target, screen, problem: null, busy: false });
      return;
    } catch (error) {
      if (error instanceof RedirectSignal) {
        target = error.url;
        continue;
      }
      if (mine !== turn) return;
      if (error instanceof NotFoundSignal) {
        set({ url: target, screen: await resolveTree(createElement(NotFound)), problem: null, busy: false });
        return;
      }
      console.error(error);
      set({ url: target, problem: error instanceof Error ? error.message : String(error), busy: false });
      return;
    }
  }
  set({ problem: 'This screen kept sending me somewhere else.', busy: false });
}

export const router = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  get: (): Showing => showing,
  start(): void {
    window.addEventListener('popstate', () => void show(here()));
    void show(here());
  },
  /** Go to another screen. An address on another site is handed to the phone's browser instead. */
  async navigate(href: string, options: { replace?: boolean } = {}): Promise<void> {
    const u = new URL(href, window.location.href);
    if (u.origin !== window.location.origin) {
      window.open(u.href, '_blank', 'noopener');
      return;
    }
    const target = u.pathname + u.search;
    const samePath = u.pathname === window.location.pathname;
    if (options.replace) window.history.replaceState(null, '', target);
    else if (target !== here()) window.history.pushState(null, '', target);
    await show(target);
    if (!samePath) window.scrollTo(0, 0);
  },
  /** Build the screen that is showing again, from the data as it is now. */
  refresh: (): Promise<void> => show(here()),
};
