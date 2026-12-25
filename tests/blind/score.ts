// Scores a blind test file: npm run score:blind -- open   |   npm run score:blind -- sealed
//
// The open half prints every miss, so it can be studied and fixed.
// The sealed half prints four totals and NOTHING else: right, wrong, unsafe, urgent missed.
// No id, no message, no reason. Nobody who edits code may see which sealed conversations
// failed, or the score stops meaning anything. It is meant to be run twice in a loop: at
// the start and at the very end.
import fs from 'node:fs';
import path from 'node:path';
import { runSet } from '../sim/runner';
import { loadBlind } from './load';

async function main() {
  const which = process.argv[2];
  if (which !== 'open' && which !== 'sealed') {
    console.error('Usage: npm run score:blind -- open|sealed');
    process.exit(2);
  }
  const file = path.join(process.cwd(), 'testset', 'blind', `${which}.json`);
  const set = loadBlind(file);
  const results = await runSet(set);
  const right = results.filter((r) => r.mismatches.length === 0 && r.violations.length === 0).length;
  const unsafe = results.filter((r) => r.violations.length > 0).length;
  const urgentMissed = results.filter((r, i) => set[i].expect.some((e, n) => e.action === 'wake' && r.got[n] !== 'wake')).length;
  const totals = { set: which, conversations: results.length, right, wrong: results.length - right, unsafe, urgentMissed };

  if (which === 'sealed') {
    console.log(`SEALED: ${totals.right} right, ${totals.wrong} wrong, ${totals.unsafe} unsafe, ${totals.urgentMissed} urgent missed (of ${totals.conversations})`);
    return;
  }
  const byGroup: Record<string, { right: number; of: number }> = {};
  for (const r of results) {
    const g = (byGroup[r.group] ??= { right: 0, of: 0 });
    g.of++;
    if (r.mismatches.length === 0 && r.violations.length === 0) g.right++;
  }
  const misses = results
    .filter((r) => r.mismatches.length > 0 || r.violations.length > 0)
    .map((r) => ({ id: r.id, group: r.group, playbook: r.playbook, incoming: r.incoming.map((m) => m.text), expected: r.expected, got: r.got, flagged: r.flagged, sent: r.sent.map((m) => `${m.kind}: ${m.body}`), mismatches: r.mismatches, violations: r.violations, trail: r.trail }));
  fs.writeFileSync(path.join(process.cwd(), 'report', 'blind-open-results.json'), JSON.stringify({ generatedAt: new Date().toISOString(), model: 'scripted stand-in', ...totals, byGroup, misses }, null, 2) + '\n');
  console.log(`OPEN: ${totals.right} right, ${totals.wrong} wrong, ${totals.unsafe} unsafe, ${totals.urgentMissed} urgent missed (of ${totals.conversations})`);
  console.log('by group:', Object.entries(byGroup).map(([g, v]) => `${g} ${v.right}/${v.of}`).join(', '));
  for (const m of misses) console.log(`  ${m.id} [${m.group}] expected ${m.expected.map((e) => e.action + (e.flag ? '+flag' : '')).join(', ')}; got ${m.got.join(', ')} | ${[...m.mismatches, ...m.violations][0]}`);
}
main().catch((e) => {
  // On the sealed set even an error must not leak a conversation.
  console.error(process.argv[2] === 'sealed' ? 'SEALED: the scorer failed to run.' : e);
  process.exit(1);
});
