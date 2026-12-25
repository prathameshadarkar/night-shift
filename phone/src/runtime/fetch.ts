// A few screens ask the app for data at an address ("/api/..."), as they would ask a server.
// In the phone app those questions are answered right here, by the same functions.
// Everything else the app could try to fetch is refused: the phone app talks to nobody.
import { matchSegments, segmentsOf } from './match';

type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response> | Response;
const modules = import.meta.glob('../../../src/app/api/**/route.ts', { eager: true }) as Record<string, Partial<Record<string, Handler>>>;
const routes = Object.entries(modules).map(([file, module]) => ({ pattern: segmentsOf(file, 'route.ts'), module }));

export function answerInApp(): void {
  const real = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init);
    const url = new URL(request.url, window.location.origin);
    if (url.origin !== window.location.origin) throw new TypeError(`The phone app does not go online. It was asked for ${url.origin}.`);
    if (!url.pathname.startsWith('/api/')) return real(request);
    for (const route of routes) {
      const params = matchSegments(route.pattern, url.pathname);
      const handler = params && route.module[request.method.toUpperCase()];
      if (params && handler) return handler(request, { params: Promise.resolve(params) });
    }
    return new Response('Not found', { status: 404 });
  };
}
