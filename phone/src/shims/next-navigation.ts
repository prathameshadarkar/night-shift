// Stand-ins for the parts of Next's navigation that the screens use.
import { useMemo, useSyncExternalStore } from 'react';
import { router } from '../runtime/router';
import { NotFoundSignal, RedirectSignal } from '../runtime/signals';

export function redirect(url: string): never {
  throw new RedirectSignal(url);
}

export function notFound(): never {
  throw new NotFoundSignal();
}

export function useRouter() {
  return useMemo(
    () => ({
      push: (href: string) => void router.navigate(href),
      replace: (href: string) => void router.navigate(href, { replace: true }),
      refresh: () => void router.refresh(),
      back: () => window.history.back(),
      forward: () => window.history.forward(),
      prefetch: () => {},
    }),
    [],
  );
}

const url = () => router.get().url;

export function usePathname(): string {
  return useSyncExternalStore(router.subscribe, () => url().split('?')[0]);
}

export function useSearchParams(): URLSearchParams {
  const query = useSyncExternalStore(router.subscribe, () => url().split('?')[1] ?? '');
  return useMemo(() => new URLSearchParams(query), [query]);
}
