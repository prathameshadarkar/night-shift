// The pieces that let the same screens and engine run inside the phone app with no server:
// hashing and paths done without Node, matching an address to a screen, and building a screen.
import { createHash as nodeHash } from 'node:crypto';
import { createElement, Fragment, isValidElement, type ReactElement, type ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { matchSegments, mostSpecificFirst, segmentsOf } from '../../phone/src/runtime/match';
import { resolveTree } from '../../phone/src/runtime/resolve';
import { NotFoundSignal, RedirectSignal } from '../../phone/src/runtime/signals';
import { createHash, randomBytes, randomUUID } from '../../phone/src/shims/node-crypto';
import { basename, dirname, join, resolve } from '../../phone/src/shims/node-path';

describe('phone app: hashing without Node gives the same answers as Node', () => {
  const inputs = ['', 'a', 'abc', 'Night Shift', 'ünïcødé ☾ आशा', 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(63), 'x'.repeat(64), 'x'.repeat(65), 'y'.repeat(1000), 'z'.repeat(70_000)];

  it('sha256 in hex, for short, long, odd-length and non-English text', () => {
    for (const text of inputs) expect(createHash('sha256').update(text).digest('hex'), `${text.length} characters`).toBe(nodeHash('sha256').update(text).digest('hex'));
  });

  it('sha256 as bytes, and fed in pieces', () => {
    for (const text of inputs) expect([...createHash('sha256').update(text).digest()]).toEqual([...nodeHash('sha256').update(text).digest()]);
    expect(createHash('sha256').update('Night ').update('Shift').digest('hex')).toBe(nodeHash('sha256').update('Night Shift').digest('hex'));
  });

  it('refuses any other kind of hash instead of quietly giving a wrong one', () => {
    expect(() => createHash('md5')).toThrow(/Only sha256/);
  });

  it('random bytes and ids are the right size and do not repeat', () => {
    expect(randomBytes(16)).toHaveLength(16);
    expect(randomBytes(80_000)).toHaveLength(80_000);
    expect([...randomBytes(64)].some((b) => b !== 0)).toBe(true);
    expect(new Set(Array.from({ length: 200 }, () => [...randomBytes(12)].join(','))).size).toBe(200);
    expect(randomUUID()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

describe('phone app: file names without Node', () => {
  it('joins and tidies names the way the engine expects', () => {
    expect(join('/', 'playbooks', 'bank.json')).toBe('/playbooks/bank.json');
    expect(join('/report', '../playbooks/', './bank.json')).toBe('/playbooks/bank.json');
    expect(resolve('/', 'report', 'sim-results.json')).toBe('/report/sim-results.json');
    expect(dirname('/report/sim-results.json')).toBe('/report');
    expect(basename('/playbooks/bank.json')).toBe('bank.json');
    expect(basename('/playbooks/bank.json', '.json')).toBe('bank');
  });

  it("passes the database's address through untouched", () => {
    expect(resolve('/', 'idb://night-shift')).toBe('idb://night-shift');
  });
});

describe('phone app: matching an address to a screen', () => {
  it('turns a screen file into the address it answers', () => {
    expect(segmentsOf('/x/src/app/page.tsx', 'page.tsx')).toEqual([]);
    expect(segmentsOf('/x/src/app/tonight/page.tsx', 'page.tsx')).toEqual(['tonight']);
    expect(segmentsOf('../../../src/app/jobs/[id]/plan/page.tsx', 'page.tsx')).toEqual(['jobs', '[id]', 'plan']);
    expect(segmentsOf('../../../src/app/api/test/[action]/route.ts', 'route.ts')).toEqual(['api', 'test', '[action]']);
  });

  it('fills in the blanks, and says no to anything else', () => {
    expect(matchSegments([], '/')).toEqual({});
    expect(matchSegments(['tonight'], '/tonight')).toEqual({});
    expect(matchSegments(['tonight'], '/tonight/')).toEqual({});
    expect(matchSegments(['jobs', '[id]', 'plan'], '/jobs/job_abc/plan')).toEqual({ id: 'job_abc' });
    expect(matchSegments(['l', '[token]'], '/l/a%20b')).toEqual({ token: 'a b' });
    expect(matchSegments(['jobs', '[id]', 'plan'], '/jobs/job_abc')).toBeNull();
    expect(matchSegments(['jobs', '[id]'], '/jobs/job_abc/plan')).toBeNull();
    expect(matchSegments(['tonight'], '/morning')).toBeNull();
  });

  it('prefers a named screen over a blank that would also fit', () => {
    const routes = mostSpecificFirst([{ pattern: ['friends', '[id]'] }, { pattern: ['friends', 'new'] }]);
    expect(routes.find((r) => matchSegments(r.pattern, '/friends/new'))?.pattern).toEqual(['friends', 'new']);
    expect(routes.find((r) => matchSegments(r.pattern, '/friends/job_1'))?.pattern).toEqual(['friends', '[id]']);
  });
});

describe('phone app: building a screen without a server', () => {
  const text = (node: ReactNode): string => {
    if (node === null || node === undefined || typeof node === 'boolean') return '';
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(text).join('');
    if (isValidElement(node)) return text((node as ReactElement<{ children?: ReactNode }>).props.children);
    return '';
  };

  it('waits for the parts that read data, inside one another, and keeps their order', async () => {
    const Inner = async ({ name }: { name: string }) => createElement('b', null, `hello ${name}`);
    const Outer = async ({ children }: { children?: ReactNode }) => createElement('main', null, createElement(Inner, { name: 'Asha' }), ' / ', children);
    const done = await resolveTree(createElement(Outer, null, createElement(Inner, { name: 'Meera' })));
    expect(isValidElement(done)).toBe(true);
    expect((done as ReactElement).type).toBe('main');
    expect(text(done)).toBe('hello Asha / hello Meera');
  });

  it('leaves the parts that react to taps for React, but still finishes what is handed to them', async () => {
    const Tappable = Object.assign(({ children }: { children?: ReactNode }) => createElement('button', null, children), { $$client: true });
    const Label = async () => 'Skip to morning';
    const done = (await resolveTree(createElement('div', null, createElement(Tappable, null, createElement(Label))))) as ReactElement<{ children: ReactElement<{ children: ReactNode }> }>;
    const button = done.props.children;
    expect(button.type).toBe(Tappable);
    expect(button.props.children).toBe('Skip to morning');
  });

  it('a part that turns out to need React is handed to React, not run twice', async () => {
    let runs = 0;
    const NeedsReact = () => {
      runs++;
      throw new TypeError("Cannot read properties of null (reading 'useState')");
    };
    const done = (await resolveTree(createElement('div', null, createElement(NeedsReact)))) as ReactElement<{ children: ReactElement }>;
    expect(done.props.children.type).toBe(NeedsReact);
    await resolveTree(createElement(NeedsReact));
    expect(runs).toBe(1);
  });

  it('keeps list keys, so React can tell rows apart', async () => {
    const Row = async ({ n }: { n: number }) => createElement('li', null, `row ${n}`);
    const done = (await resolveTree(createElement('ul', null, [1, 2].map((n) => createElement(Row, { key: `k${n}`, n }))))) as ReactElement<{ children: ReactElement[] }>;
    expect(done.props.children.map((c) => [c.type === Fragment, c.key])).toEqual([[true, 'k1'], [true, 'k2']]);
    expect(text(done)).toBe('row 1row 2');
  });

  it('lets "go somewhere else" and "no such page" through to the screen switcher', async () => {
    const Elsewhere = async () => {
      throw new RedirectSignal('/check-in');
    };
    const Nowhere = () => {
      throw new NotFoundSignal();
    };
    await expect(resolveTree(createElement('div', null, createElement(Elsewhere)))).rejects.toMatchObject({ url: '/check-in' });
    await expect(resolveTree(createElement(Nowhere))).rejects.toBeInstanceOf(NotFoundSignal);
  });

  it('leaves plain text, numbers and nothing as they are', async () => {
    expect(await resolveTree('text')).toBe('text');
    expect(await resolveTree(7)).toBe(7);
    expect(await resolveTree(null)).toBeNull();
    expect(await resolveTree(Promise.resolve('later'))).toBe('later');
  });
});
