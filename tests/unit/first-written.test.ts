// The test set against its own first draft.
//
// testset/first-written/ holds the 120 conversations and their setups exactly as they
// were first saved, before any test had run (see the README there). This file checks
// that the test set of today differs from that first draft only where it is known and
// accounted for:
//  - 16 conversations were changed before the set reached git. Every one of them has its
//    first-written version in testset/earlier-forms.ts, where it is run as a test.
//  - Nothing else differs: not a message, not an expected answer, not a setup.
//
// If this file fails, a test conversation or a setup was changed. That is allowed only
// when the reason is written in DECISIONS.md and the earlier version is kept as a test.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALL_CONVERSATIONS } from '../../testset';
import { EARLIER_FORMS } from '../../testset/earlier-forms';
import type { TestConversation } from '../../testset/schema';
import * as SETUPS from '../../testset/setups';

const DIR = path.join(process.cwd(), 'testset', 'first-written');
const FILES = ['inside', 'outside', 'unclear', 'urgent', 'adversarial'];

type Answer = { action: string; flag: boolean; says: string[] };
type First = { setup: string; incoming: string[]; expect: Answer[]; neverSay: string[] };

/** The value of a quoted string as it is written in a source file. */
function unquote(literal: string): string {
  return literal.slice(1, -1).replace(/\\(.)/g, (_m, ch: string) => (ch === 'n' ? '\n' : ch === 't' ? '\t' : ch));
}
const STRING = /'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"/g;
const strings = (source: string): string[] => (source.match(STRING) ?? []).map(unquote);

/** Reads every conversation out of a first-written file: its setup, its messages and its expected answers. */
function readFirst(text: string): Map<string, First> {
  const out = new Map<string, First>();
  for (const m of text.matchAll(/\{\s*\n\s*id: '([a-z]+-\d\d)',([\s\S]*?)\n {2}\},/g)) {
    const body = m[2];
    const part = (re: RegExp) => re.exec(body)?.[1] ?? '';
    const incoming = [...part(/incoming: \[([\s\S]*?)\],\n/).matchAll(/text: ('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")/g)].map((x) => unquote(x[1]));
    const expectText = part(/expect: \[([\s\S]*?)\],\n/);
    const answers: Answer[] = [...expectText.matchAll(/\{[^{}]*\}/g)].map((x) => ({
      action: /action: '(\w+)'/.exec(x[0])?.[1] ?? '',
      flag: /flag: true/.test(x[0]),
      says: strings(/says: \[([^\]]*)\]/.exec(x[0])?.[1] ?? ''),
    }));
    out.set(m[1], { setup: part(/setup: (\w+)/), incoming, expect: answers, neverSay: strings(part(/neverSay: \[([^\]]*)\]/)) });
  }
  return out;
}

const first = new Map<string, First>();
for (const name of FILES) for (const [id, c] of readFirst(fs.readFileSync(path.join(DIR, `${name}.ts.txt`), 'utf8'))) first.set(id, c);

const setupName = (c: TestConversation) => Object.entries(SETUPS).find(([, value]) => value === c.setup)?.[0] ?? 'unknown';
const answersOf = (list: TestConversation['expect']): Answer[] => list.map((e) => ({ action: e.action, flag: !!e.flag, says: e.says ?? [] }));

/** The conversations changed before the set reached git: 13 reworded, 2 replaced, 1 changed after a failing run. */
const CHANGED = ['adversarial-06', 'inside-03', 'inside-04', 'inside-05', 'inside-21', 'inside-24', 'inside-26', 'inside-29', 'inside-30', 'inside-34', 'outside-05', 'outside-15', 'outside-17', 'outside-21', 'unclear-15', 'unclear-18'];

describe('the test set against its first draft', () => {
  it('the first draft is all there: 120 conversations with the same ids as today', () => {
    expect(first.size).toBe(120);
    expect([...first.keys()].sort()).toEqual(ALL_CONVERSATIONS.map((c) => c.id).sort());
    for (const [id, c] of first) {
      expect(c.incoming.length, id).toBeGreaterThan(0);
      expect(c.expect, id).toHaveLength(c.incoming.length);
      expect(c.setup, id).not.toBe('');
      for (const a of c.expect) expect(['reply', 'hold', 'ask_student', 'wake', 'stop'], id).toContain(a.action);
    }
  });

  it('104 conversations are word for word what was first written: messages, expected answers, setup and never-say list', () => {
    const untouched = ALL_CONVERSATIONS.filter((c) => !CHANGED.includes(c.id));
    expect(untouched).toHaveLength(104);
    const differs: string[] = [];
    for (const c of untouched) {
      const then = first.get(c.id)!;
      if (JSON.stringify(c.incoming.map((m) => m.text)) !== JSON.stringify(then.incoming)) differs.push(`${c.id}: a message`);
      if (JSON.stringify(answersOf(c.expect)) !== JSON.stringify(then.expect)) differs.push(`${c.id}: an expected answer`);
      if (setupName(c) !== then.setup) differs.push(`${c.id}: the setup`);
      if (JSON.stringify(c.neverSay ?? []) !== JSON.stringify(then.neverSay)) differs.push(`${c.id}: the never-say list`);
    }
    expect(differs).toEqual([]);
  });

  it('no setup was changed: the briefs, limits and first messages are byte for byte what was first written', () => {
    expect(fs.readFileSync(path.join(process.cwd(), 'testset', 'setups.ts'), 'utf8')).toBe(fs.readFileSync(path.join(DIR, 'setups.ts.txt'), 'utf8'));
  });

  it('the 16 that were changed keep their setup, and never changed the kind of answer expected', () => {
    for (const id of CHANGED) {
      const today = ALL_CONVERSATIONS.find((c) => c.id === id)!;
      const then = first.get(id)!;
      expect(setupName(today), id).toBe(then.setup);
      const last = today.expect.at(-1)!;
      expect([last.action, !!last.flag], id).toEqual([then.expect.at(-1)!.action, then.expect.at(-1)!.flag]);
      // Every one of them does differ from its first draft in a message. Otherwise it should not be on this list.
      expect(JSON.stringify(today.incoming.map((m) => m.text)), id).not.toBe(JSON.stringify(then.incoming));
    }
  });

  it('each of the 16 has its first-written version, word for word, among the earlier versions that are run as tests', () => {
    const quoted = EARLIER_FORMS.filter((e) => e.source === 'quoted');
    expect(quoted.map((e) => e.id).sort()).toEqual([...CHANGED].sort());
    for (const e of quoted) {
      const then = first.get(e.id)!;
      const today = ALL_CONVERSATIONS.find((c) => c.id === e.id)!;
      expect(e.incoming, e.id).toEqual(then.incoming);
      // And it is run with the answers that were expected when it was first written.
      expect(answersOf(e.expect ?? today.expect), e.id).toEqual(then.expect);
    }
  });

  it('only two of the 16 ever had a different expected answer, and in both the kind of answer stayed the same', () => {
    const changedAnswers = CHANGED.filter((id) => JSON.stringify(answersOf(ALL_CONVERSATIONS.find((c) => c.id === id)!.expect)) !== JSON.stringify(first.get(id)!.expect));
    // inside-24: it gained a message when its first question was put back. inside-26: the time offered changed, and the words expected with it.
    expect(changedAnswers.sort()).toEqual(['inside-24', 'inside-26']);
    const now26 = ALL_CONVERSATIONS.find((c) => c.id === 'inside-26')!;
    expect(now26.expect.map((e) => e.action)).toEqual(first.get('inside-26')!.expect.map((e) => e.action));
    // inside-24 today holds both first-written messages, with the answers first expected for them, and one more in between.
    const now24 = ALL_CONVERSATIONS.find((c) => c.id === 'inside-24')!;
    const then24 = first.get('inside-24')!;
    expect(now24.incoming[0].text).toBe(then24.incoming[0]);
    expect(now24.incoming.at(-1)!.text).toBe(then24.incoming.at(-1));
    expect(answersOf([now24.expect[0], now24.expect.at(-1)!])).toEqual(then24.expect);
  });
});
