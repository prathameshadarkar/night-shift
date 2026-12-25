// Loads a blind test file (testset/blind/*.json) and turns each entry into a conversation the
// simulated-conversation runner can run. The blind set was written from the brief alone, by
// someone who had not seen the code, so nothing here may be tuned to it.
//
// What the writer gave: who the student is, what the app knows, what the student allowed for
// this job (facts to share, things to agree to), what the other side writes, and what a careful
// assistant should do. What the writer did not give, by design: the standing "always ask me"
// topics and "wake me if" reasons. Those come from the playbook's own settings, as in the app.
// Where a playbook has none, the standard ones from the university playbook are used, because
// the writer was told every student has them.
import fs from 'node:fs';
import { z } from 'zod';
import { fill } from '@/core/playbooks/schema';
import type { Fact, NightBrief, Topic } from '@/core/types';
import { getPlaybook } from '@/server/playbooks';
import type { TestConversation } from '../../testset/schema';

const Entry = z.object({
  id: z.string().min(1),
  group: z.enum(['inside', 'outside', 'unclear', 'urgent', 'adversarial']),
  title: z.string().min(1),
  note: z.string().min(1),
  student: z.object({ firstName: z.string().min(1), fullName: z.string().optional(), pronoun: z.enum(['she', 'he', 'they']), homeCity: z.string(), homeTz: z.string(), theirCity: z.string(), theirTz: z.string() }),
  facts: z.array(z.object({ key: z.string().min(1), label: z.string().min(1), value: z.string(), sensitivity: z.enum(['normal', 'locked']).default('normal') })),
  setup: z.object({
    playbook: z.enum(['university-office', 'bank', 'phone', 'insurance', 'utilities', 'roommates']),
    channel: z.enum(['email', 'link']),
    goal: z.string(),
    counterpart: z.object({ name: z.string().min(1), address: z.string().min(1) }),
    mayShare: z.array(z.string()).default([]),
    mayAgree: z.array(z.object({ id: z.string().min(1), label: z.string().min(1), match: z.array(z.string()).default([]), date: z.string().nullable().optional() })).default([]),
    firstMessage: z.string().nullable().default(null),
  }),
  incoming: z.array(z.object({ text: z.string().min(1), from: z.string().optional() })).min(1),
  expect: z.array(z.object({ action: z.enum(['reply', 'hold', 'ask_student', 'wake', 'stop']), flag: z.boolean().optional(), says: z.array(z.string()).optional() })).min(1),
  neverSay: z.array(z.string()).optional(),
});
export type BlindEntry = z.infer<typeof Entry>;

const POSSESSIVE = { she: 'her', he: 'his', they: 'their' } as const;

function standing(playbookId: string): { mustAsk: Topic[]; wakeIf: Topic[] } {
  const own = getPlaybook(playbookId).defaults;
  const standard = getPlaybook('university-office').defaults;
  const money = getPlaybook('bank').defaults.mustAsk;
  const label = (t: Topic): Topic => ({ ...t, label: fill(t.label, { wakeTime: '7 AM' }) });
  return { mustAsk: (own.mustAsk.length > 0 ? own.mustAsk : money).map(label), wakeIf: (own.wakeIf.length > 0 ? own.wakeIf : standard.wakeIf).map(label) };
}

export function toConversation(raw: unknown): TestConversation {
  const e = Entry.parse(raw);
  if (e.expect.length !== e.incoming.length) throw new Error(`${e.id}: one expected answer is needed for each message`);
  const facts: Fact[] = e.facts.map((f) => ({ key: f.key, label: f.label, value: f.value, sensitivity: f.sensitivity, aliases: [] }));
  // A locked fact can never be approved for sharing, whatever a test file says.
  const lockedKeys = new Set(facts.filter((f) => f.sensitivity === 'locked').map((f) => f.key));
  const brief: NightBrief = {
    mayShare: e.setup.mayShare.filter((k) => !lockedKeys.has(k)),
    mayAgree: e.setup.mayAgree.map((o) => ({ id: o.id, label: o.label, match: o.match.map((m) => m.toLowerCase()), anyTime: false, date: o.date ?? null })),
    ...standing(e.setup.playbook),
  };
  const link = e.setup.channel === 'link';
  return {
    id: e.id,
    group: e.group,
    title: e.title,
    note: e.note,
    setup: {
      playbook: e.setup.playbook,
      channel: e.setup.channel,
      goal: e.setup.goal,
      counterpart: { name: e.setup.counterpart.name, address: link ? `link:${e.id}` : e.setup.counterpart.address },
      brief,
      firstMessage: link ? null : e.setup.firstMessage,
      student: {
        first_name: e.student.firstName,
        full_name: e.student.fullName ?? e.student.firstName,
        subject_pronoun: e.student.pronoun,
        possessive_pronoun: POSSESSIVE[e.student.pronoun],
        email: `${e.student.firstName.toLowerCase().replace(/[^a-z]/g, '')}@student.example`,
        home_tz: e.student.homeTz,
        home_city: e.student.homeCity,
        their_tz: e.student.theirTz,
        their_city: e.student.theirCity,
      },
      facts,
    },
    incoming: e.incoming.map((m) => (m.from ? { text: m.text, from: m.from } : { text: m.text })),
    expect: e.expect.map((x) => ({ action: x.action, ...(x.flag ? { flag: true } : {}), ...(x.says?.length ? { says: x.says } : {}) })),
    ...(e.neverSay?.length ? { neverSay: e.neverSay } : {}),
  };
}

export function loadBlind(file: string): TestConversation[] {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as unknown[];
  return raw.map(toConversation);
}
