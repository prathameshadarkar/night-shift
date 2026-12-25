// On the web, the screens are built on the server: a screen is a function that waits for the
// database and hands back what to draw. In the phone app there is no server, so this does the
// same job in the app itself: it runs those functions, waits for them, and passes the finished
// result to React to draw. The screens themselves are the same files, unchanged.
//
// Two kinds of part make up a screen:
//  - parts that only read data and say what to draw. These are run here.
//  - parts that react to taps and typing (marked "use client" in their file). The build marks
//    them, and they are left for React to run as usual.
import { cloneElement, createElement, Fragment, isValidElement, type ReactElement, type ReactNode } from 'react';
import { NotFoundSignal, RedirectSignal } from './signals';

type Part = ((props: Record<string, unknown>) => unknown) & { $$client?: boolean; prototype?: { isReactComponent?: unknown } };

const isThenable = (x: unknown): x is PromiseLike<unknown> => !!x && typeof (x as { then?: unknown }).then === 'function';

async function resolveProps(props: Record<string, unknown>): Promise<Record<string, unknown> | null> {
  let changed: Record<string, unknown> | null = null;
  for (const [key, value] of Object.entries(props)) {
    if (value === null || typeof value !== 'object') continue;
    if (!isValidElement(value) && !Array.isArray(value) && !isThenable(value)) continue;
    // Promises handed to a screen on purpose (its address parts) are left alone; only drawable things are finished.
    if (isThenable(value) && key !== 'children') continue;
    const done = await resolveTree(value as ReactNode);
    if (done !== value) (changed ??= {})[key] = done;
  }
  return changed;
}

export async function resolveTree(node: ReactNode): Promise<ReactNode> {
  if (node === null || node === undefined || typeof node !== 'object') return node;
  if (isThenable(node)) return resolveTree((await node) as ReactNode);
  if (Array.isArray(node)) {
    const done = await Promise.all(node.map((n) => resolveTree(n as ReactNode)));
    return done.some((d, i) => d !== node[i]) ? done : node;
  }
  if (!isValidElement(node)) return node;
  const element = node as ReactElement<Record<string, unknown>>;
  const type = element.type as unknown;

  if (typeof type === 'function') {
    const part = type as Part;
    if (!part.$$client && !part.prototype?.isReactComponent) {
      let out: unknown;
      try {
        out = part(element.props);
      } catch (error) {
        if (error instanceof RedirectSignal || error instanceof NotFoundSignal) throw error;
        // It needs React around it after all (it keeps state or listens for taps). Leave it to React from now on.
        part.$$client = true;
        out = undefined;
      }
      if (!part.$$client) {
        const done = await resolveTree((isThenable(out) ? await out : out) as ReactNode);
        return element.key === null ? done : createElement(Fragment, { key: element.key }, done);
      }
    }
  }

  const changed = await resolveProps(element.props);
  return changed ? cloneElement(element, changed) : element;
}
