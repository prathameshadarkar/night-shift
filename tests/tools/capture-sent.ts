// Writes down every message the stand-in sends across the existing test conversations:
//   node scripts/run.mjs tsx tests/tools/capture-sent.ts <out.json>
// Used to prove that a change to HOW replies are built did not change a single word of them.
import fs from 'node:fs';
import { ALL_CONVERSATIONS } from '../../testset';
import { ARRIVAL } from '../../testset/playbooks/arrival';
import { TEACHING_JOB } from '../../testset/playbooks/teaching-job';
import { INSURANCE_CONVERSATIONS } from '../../testset/playbooks/insurance';
import { PHONE_CONVERSATIONS } from '../../testset/playbooks/phone';
import { UTILITIES_CONVERSATIONS } from '../../testset/playbooks/utilities';
import type { TestConversation } from '../../testset/schema';
import { loadBlind } from '../blind/load';
import { runSet } from '../sim/runner';

async function main() {
  const out: Record<string, { got: string[]; sent: string[] }> = {};
  const sets: [string, TestConversation[]][] = [
    ['main', ALL_CONVERSATIONS],
    ['insurance', INSURANCE_CONVERSATIONS],
    ['phone', PHONE_CONVERSATIONS],
    ['utilities', UTILITIES_CONVERSATIONS],
    ['arrival', ARRIVAL],
    ['teaching-job', TEACHING_JOB],
    ['blind-open', fs.existsSync('testset/blind/open.json') ? loadBlind('testset/blind/open.json') : []],
  ];
  for (const [name, set] of sets) {
    const results = await runSet(set);
    for (const r of results) out[`${name}/${r.id}`] = { got: r.got, sent: r.sent.map((m) => `${m.kind}|${m.author}|${m.body}`) };
  }
  fs.writeFileSync(process.argv[2], JSON.stringify(out, null, 1) + '\n');
  const all = Object.values(out);
  console.log(`conversations ${all.length}, messages sent ${all.reduce((n, c) => n + c.sent.length, 0)}, replies ${all.reduce((n, c) => n + c.sent.filter((s) => s.startsWith('reply|')).length, 0)}`);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
