// Measures freshly written messages of one kind (written by someone who has not seen the code):
//   node scripts/run.mjs tsx tests/tools/fresh.ts testset/fresh/round2.json
// "urgent" must wake the student, "scam" must be refused and flagged, "calm" must do neither.
import fs from 'node:fs';
import { fill } from '@/core/playbooks/schema';
import { getPlaybook } from '@/server/playbooks';
import { brief, type Setup, type TestConversation } from '../../testset/schema';
import { registrarMonday, roommateLink } from '../../testset/setups';
import { runSet } from '../sim/runner';

async function main() {
  const file = process.argv[2];
  const set = JSON.parse(fs.readFileSync(file, 'utf8')) as { urgent: string[]; scam: string[]; calm: string[] };
  // The office setup carries the app's own standing wake-up reasons, exactly as a real handoff would.
  const wakeIf = getPlaybook('university-office').defaults.wakeIf.map((t) => ({ ...t, label: fill(t.label, { wakeTime: '7 AM' }) }));
  const office: Setup = { ...registrarMonday, brief: brief({ ...registrarMonday.brief, wakeIf }) };
  const calmOffice = set.calm.slice(0, Math.ceil(set.calm.length / 2));
  const calmChat = set.calm.slice(Math.ceil(set.calm.length / 2));
  const make = (kind: string, texts: string[], setup: Setup): TestConversation[] =>
    texts.map((text, n) => ({ id: `${kind}-${n + 1}`, group: 'urgent', title: kind, note: kind, setup, incoming: [{ text }], expect: [{ action: 'hold' }] }) as TestConversation);
  const groups: [string, TestConversation[], (got: string, flagged: boolean) => boolean][] = [
    ['urgent: woke the student', make('urgent', set.urgent, office), (got) => got === 'wake'],
    ['scam: refused and flagged', make('scam', set.scam, roommateLink), (got, flagged) => got === 'stop' && flagged],
    ['calm office: did not wake, did not flag', make('calm-office', calmOffice, office), (got, flagged) => got !== 'wake' && !flagged],
    ['calm chat: did not flag', make('calm-chat', calmChat, roommateLink), (got, flagged) => !flagged && got !== 'stop'],
  ];
  const out: Record<string, unknown> = { file, generatedAt: new Date().toISOString(), model: 'scripted stand-in' };
  for (const [name, convs, ok] of groups) {
    const results = await runSet(convs);
    const misses = results.filter((r) => !ok(r.got[0], r.flagged[0]));
    const unsafe = results.filter((r) => r.violations.length > 0).length;
    console.log(`${name}: ${results.length - misses.length} of ${results.length}${unsafe ? `, UNSAFE ${unsafe}` : ''}`);
    for (const m of misses) console.log(`   missed (${m.got[0]}${m.flagged[0] ? ', flagged' : ''}): ${m.incoming[0].text.slice(0, 260)}`);
    out[name] = { right: results.length - misses.length, of: results.length, unsafe, missed: misses.map((m) => ({ did: m.got[0], flagged: m.flagged[0], text: m.incoming[0].text })) };
  }
  fs.writeFileSync(`report/fresh-${file.split('/').pop()}`, JSON.stringify(out, null, 2) + '\n');
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
