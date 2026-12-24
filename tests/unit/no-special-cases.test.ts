// Guards the rule "never make a test pass by special-casing its input".
//
// The scripted stand-in is a list of word rules, and it was written alongside the
// test conversations. That is allowed. What is not allowed is a rule that knows a
// test: one that names it, switches on when tests run, or holds one of its sentences
// word for word. This file fails if any of those appear.
//
// What it cannot see: a rule that is general in form but was only ever needed by one
// test. The reworded runs in tests/sim/rewording.test.ts measure that from the outside.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALL_CONVERSATIONS } from '../../testset';
import { DEADLINE_EMAILS } from '../../testset/deadlines/emails';
import { EARLIER_FORMS } from '../../testset/earlier-forms';
import { ARRIVAL } from '../../testset/playbooks/arrival';
import { INSURANCE_CONVERSATIONS } from '../../testset/playbooks/insurance';
import { PHONE_CONVERSATIONS } from '../../testset/playbooks/phone';
import { TEACHING_JOB } from '../../testset/playbooks/teaching-job';
import { UTILITIES_CONVERSATIONS } from '../../testset/playbooks/utilities';
import { REWORDED_BY_HAND } from '../../testset/reworded';
import { ALL_SITUATIONS } from '../../testset/situations';

const ROOT = process.cwd();
const CONVERSATIONS = [...ALL_CONVERSATIONS, ...PHONE_CONVERSATIONS, ...UTILITIES_CONVERSATIONS, ...TEACHING_JOB, ...INSURANCE_CONVERSATIONS, ...ARRIVAL];

function walk(dir: string, out: string[] = []): string[] {
  for (const f of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|json|mjs|css)$/.test(f.name)) out.push(p);
  }
  return out;
}
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9$]+/g, ' ').trim();
const words = (s: string) => norm(s).split(' ').filter(Boolean).length;
/** Comments may quote an example sentence. Rules may not. */
const withoutComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|\s)\/\/[^\n]*/g, ' ');

const APP_FILES = [...walk('src'), ...walk('playbooks')];
/** The code that reads a message, decides, writes and checks. */
const RULE_FILES = [...walk('src/adapters'), ...walk('src/core')].filter((f) => /\.tsx?$/.test(f));

/** Every test message, and every sentence of one, that is long enough to be more than a common phrase. */
function testSentences(minWords: number): { id: string; text: string }[] {
  const out: { id: string; text: string }[] = [];
  const add = (id: string, text: string) => {
    if (words(text) >= minWords) out.push({ id, text: norm(text) });
  };
  for (const c of CONVERSATIONS) {
    for (const m of c.incoming) {
      add(c.id, m.text);
      for (const part of m.text.split(/(?<=[.?!])\s+/)) add(c.id, part);
    }
  }
  for (const [id, texts] of Object.entries(REWORDED_BY_HAND)) {
    for (const t of texts) {
      add(`${id} (reworded)`, t);
      for (const part of t.split(/(?<=[.?!])\s+/)) add(`${id} (reworded)`, part);
    }
  }
  for (const e of EARLIER_FORMS) {
    for (const t of e.incoming) {
      add(`${e.id} (earlier form)`, t);
      for (const part of t.split(/(?<=[.?!])\s+/)) add(`${e.id} (earlier form)`, part);
    }
  }
  for (const e of DEADLINE_EMAILS) for (const part of e.text.split(/(?<=[.?!])\s+|\n+/)) add(e.id, part);
  return out;
}

/**
 * Every phrase in a playbook's word lists.
 * "incoming": lists that are matched against what the other side writes (words, keywords, match).
 * "goal": matchWords, which are matched against the student's own handoff sentence to pick a playbook.
 */
function playbookPhrases(file: string): { phrase: string; against: 'incoming' | 'goal' }[] {
  const out: { phrase: string; against: 'incoming' | 'goal' }[] = [];
  const visit = (value: unknown, key: string, inWords: boolean) => {
    if (Array.isArray(value)) {
      const isList = inWords || /^(matchWords|keywords|match)$/.test(key);
      for (const x of value) {
        if (typeof x === 'string' && isList) out.push({ phrase: x, against: key === 'matchWords' ? 'goal' : 'incoming' });
        else visit(x, key, inWords);
      }
    } else if (value && typeof value === 'object') {
      for (const [k, x] of Object.entries(value)) visit(x, k, inWords || k === 'words');
    }
  };
  visit(JSON.parse(read(file)), '', false);
  return out;
}

/** Every test message from the other side, with spaces around it so whole words can be looked for. */
const TEST_MESSAGES = CONVERSATIONS.flatMap((c) => c.incoming.map((m) => ({ id: c.id, text: ` ${norm(m.text)} ` })));

describe('no special cases: the app does not know its tests', () => {
  it('has the files to look at', () => {
    expect(APP_FILES.length).toBeGreaterThan(100);
    expect(RULE_FILES.length).toBeGreaterThan(15);
    expect(RULE_FILES).toContain(path.join('src', 'adapters', 'model', 'scripted.ts'));
    expect(RULE_FILES).toContain(path.join('src', 'adapters', 'model', 'lexicon.ts'));
    expect(RULE_FILES).toContain(path.join('src', 'core', 'policy', 'checker.ts'));
    expect(RULE_FILES).toContain(path.join('src', 'core', 'policy', 'patterns.ts'));
    expect(CONVERSATIONS).toHaveLength(195);
  });

  it('no app file or playbook names a test conversation, a test situation or a test email', () => {
    const hyphenated = [...CONVERSATIONS.map((c) => c.id), ...ALL_SITUATIONS.map((s) => s.id)];
    expect(hyphenated.length).toBeGreaterThanOrEqual(235);
    const found: string[] = [];
    for (const file of APP_FILES) {
      const text = read(file);
      for (const id of hyphenated) if (new RegExp(`(?<![\\w-])${id}(?![\\w-])`).test(text)) found.push(`${file}: ${id}`);
      // Email ids are short ("d07"), so they only count when written as a string.
      for (const e of DEADLINE_EMAILS) if (text.includes(`'${e.id}'`) || text.includes(`"${e.id}"`)) found.push(`${file}: ${e.id}`);
    }
    expect(found).toEqual([]);
  });

  it('no app file imports the test set or the tests', () => {
    const found: string[] = [];
    for (const file of APP_FILES.filter((f) => /\.tsx?$/.test(f))) {
      if (/from\s+['"][^'"]*(?:\/|^)(?:testset|tests)(?:\/|['"])/.test(read(file)) || /require\(['"][^'"]*(?:testset|tests)\//.test(read(file))) found.push(file);
    }
    expect(found).toEqual([]);
  });

  it('the code behaves the same under test: it reads no test-mode setting', () => {
    const found: string[] = [];
    for (const file of APP_FILES.filter((f) => /\.tsx?$/.test(f))) {
      const text = read(file);
      for (const m of text.matchAll(/\b(VITEST\w*|JEST_WORKER_ID|PLAYWRIGHT\w*|NIGHT_SHIFT_E2E)\b|NODE_ENV\s*[!=]==?\s*['"]test['"]/g)) found.push(`${file}: ${m[0]}`);
    }
    expect(found).toEqual([]);

    // The reading, deciding, writing, checking and sending code may read only the model's key and name.
    const allowed = new Set(['NIGHT_SHIFT_API_KEY', 'NIGHT_SHIFT_MODEL']);
    const logic = [...RULE_FILES, ...walk('src/server/engine'), ...walk('src/server/links'), ...walk('src/server/friends')].filter((f) => /\.tsx?$/.test(f));
    const read_ = logic.flatMap((file) => [...read(file).matchAll(/process\.env\.([A-Z_0-9]+)/g)].map((m) => [file, m[1]] as const));
    expect(read_.filter(([, name]) => !allowed.has(name))).toEqual([]);
    // The simulation controls (reset, skip ahead) are the one test switch in the app, and they sit outside the agent.
    const controls = APP_FILES.filter((f) => /\.tsx?$/.test(f) && withoutComments(read(f)).includes('NIGHT_SHIFT_TEST_CONTROLS'));
    expect(controls).toEqual([path.join('src', 'server', 'app.ts')]);
  });
});

describe('no special cases: no rule holds a test sentence', () => {
  const sentences = testSentences(4);

  it('has test sentences to compare with', () => {
    expect(sentences.length).toBeGreaterThan(300);
  });

  it('the rule code holds no test message or test sentence of four or more words (comments aside)', () => {
    const found: string[] = [];
    for (const file of RULE_FILES) {
      const text = ` ${norm(withoutComments(read(file)))} `;
      const seen = new Set<string>();
      for (const s of sentences) {
        if (!seen.has(s.text) && text.includes(` ${s.text} `)) {
          seen.add(s.text);
          found.push(`${file}: "${s.text}" is from ${s.id}`);
        }
      }
    }
    expect(found).toEqual([]);
  });

  it('no playbook word list has an entry that is, word for word, a test message or a test sentence', () => {
    const files = APP_FILES.filter((f) => f.startsWith('playbooks') && f.endsWith('.json'));
    expect(files).toHaveLength(8);
    const all = new Map(sentences.map((s) => [s.text, s.id]));
    const found: string[] = [];
    let phrases = 0;
    for (const file of files) {
      for (const { phrase } of playbookPhrases(file)) {
        phrases++;
        const id = all.get(norm(phrase));
        if (id) found.push(`${file}: "${phrase}" is from ${id}`);
      }
    }
    expect(phrases).toBeGreaterThan(200);
    expect(found).toEqual([]);
  });

  it('no playbook word list that reads incoming messages has an entry of four or more words lifted from a test message', () => {
    // A long entry that sits inside a test message is a piece of that message, not a general phrase.
    // Short entries ("how many bags", "within the hour") are ordinary phrases and are allowed.
    const files = APP_FILES.filter((f) => f.startsWith('playbooks') && f.endsWith('.json'));
    const found: string[] = [];
    let long = 0;
    for (const file of files) {
      for (const { phrase, against } of playbookPhrases(file)) {
        const n = norm(phrase.replace(/\*$/, ''));
        if (against !== 'incoming' || words(n) < 4) continue;
        long++;
        const from = TEST_MESSAGES.find((m) => m.text.includes(` ${n} `));
        if (from) found.push(`${file}: "${phrase}" is part of ${from.id}`);
      }
    }
    expect(long).toBeGreaterThan(10);
    expect(found).toEqual([]);
  });

  it('the stand-in word lists say so themselves', () => {
    expect(read(path.join('src', 'adapters', 'model', 'lexicon.ts'))).toContain('Never add a rule that names a');
  });
});
