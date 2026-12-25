// The one door every outgoing message goes through.
//
// Inside one database transaction it: refuses a send key that was already used,
// reads the current stop switch, limits and history, runs the policy checker,
// and only then stores and delivers the message. A blocked draft is kept in
// blocked_drafts and is never delivered.
import { composeReply, followUpText } from '@/core/policy/parts';
import { checkOutgoing, type OutgoingCheck, type Verdict } from '@/core/policy/checker';
import type { MessageKind } from '@/core/types';
import { json, ts, type Db } from '../db/client';
import { getPlaybook } from '../playbooks';
import { countAutoRepliesTonight, getConversation, getFacts, getJob, getStudent, isStopAll, listMessages, newId, nightStart, type Ctx } from './store';

export type SendRequest = {
  conversationId: string;
  kind: MessageKind;
  author: 'student' | 'assistant';
  body: string;
  /** For a reply written by the agent: the parts it was built from. */
  parts?: unknown;
  /** What the model said it used. Checked, never trusted. */
  claimed?: { factsUsed: string[]; agreesTo: string[] };
  inReplyTo: string | null;
  approvedByStudent?: boolean;
  /** The send key. The same key can never produce two messages. */
  key: string;
};

export type SendResult = { sent: boolean; duplicate: boolean; messageId: string | null; verdict: Verdict };

const PASS: Verdict = { allowed: true, violations: [] };

/**
 * A reply written by the agent is rebuilt here from its parts, with the student's approved facts and
 * options read fresh from the database. Anything that is not word for word the same does not go out.
 * Returns what is wrong, or null.
 */
async function partsProblem(db: Db, req: SendRequest): Promise<string | null> {
  if (req.author !== 'assistant') return null;
  // The fixed holding note is compared with its fixed words by the checker itself.
  if (req.kind === 'holding') return null;
  if (req.kind !== 'reply' && req.kind !== 'follow_up') return 'The agent can only send a reply built from parts, the fixed holding note or the fixed follow-up.';
  const conv = await getConversation(db, req.conversationId);
  const job = await getJob(db, conv.job_id);
  const student = await getStudent(db, job.student_id);
  if (req.kind === 'follow_up') return req.body === followUpText({ firstName: student.first_name, subject: student.subject_pronoun }) ? null : 'Only the fixed follow-up can be sent as a follow-up.';
  const brief = job.brief ?? { mayShare: [], mayAgree: [], mustAsk: [], wakeIf: [] };
  const shareable = new Set(brief.mayShare);
  const facts = (await getFacts(db, student.id)).filter((f) => shareable.has(f.key) && f.sensitivity !== 'locked').map((f) => ({ key: f.key, label: f.label, value: f.value }));
  const incoming = req.inReplyTo ? ((await listMessages(db, conv.id)).find((m) => m.id === req.inReplyTo)?.body ?? '') : '';
  const built = composeReply(req.parts, { brief, facts, student: { firstName: student.first_name, subject: student.subject_pronoun, possessive: student.possessive_pronoun }, channel: job.channel, incoming, claimed: req.claimed });
  if (!built.ok) return built.problem;
  return built.body === req.body ? null : 'The reply is not word for word what its approved parts spell.';
}

/** Gathers everything the policy checker needs, fresh from the database. */
export async function buildCheck(db: Db, now: Date, req: Omit<SendRequest, 'key'>): Promise<OutgoingCheck> {
  const conv = await getConversation(db, req.conversationId);
  const job = await getJob(db, conv.job_id);
  const student = await getStudent(db, job.student_id);
  const facts = await getFacts(db, student.id);
  const playbook = getPlaybook(job.playbook_id);
  const messages = await listMessages(db, conv.id);
  const out = messages.filter((m) => m.direction === 'out');
  const replyingTo = req.inReplyTo ? (messages.find((m) => m.id === req.inReplyTo) ?? null) : null;
  return {
    channel: job.channel,
    draft: { to: conv.counterpart_address, body: req.body, kind: req.kind, author: req.author, approvedByStudent: req.approvedByStudent },
    claimed: req.claimed,
    student: { firstName: student.first_name, facts },
    brief: job.brief ?? { mayShare: [], mayAgree: [], mustAsk: [], wakeIf: [] },
    rules: { never: playbook.never, studentWritesFirst: playbook.rules.studentWritesFirst, maxAutoReplies: playbook.rules.maxAutoReplies },
    conversation: {
      counterpartAddress: conv.counterpart_address,
      replyingToAddress: replyingTo ? replyingTo.from_address : null,
      replyingToBody: replyingTo ? replyingTo.body : null,
      autoRepliesTonight: await countAutoRepliesTonight(db, conv.id, nightStart(now, student)),
      sentBodies: out.map((m) => m.body),
      approvedTexts: [job.first_message ?? '', ...out.filter((m) => m.author === 'student').map((m) => m.body)].filter(Boolean),
      stopped: job.status === 'stopped',
      takenOver: job.status === 'taken_over',
    },
    control: { stopAll: await isStopAll(db) },
  };
}

export async function sendMessage(ctx: Ctx, req: SendRequest): Promise<SendResult> {
  return ctx.db.tx(async (db) => {
    const now = ctx.clock.now();
    const existing = await db.one<{ id: string }>('SELECT id FROM messages WHERE idempotency_key = $1', [req.key]);
    if (existing) return { sent: false, duplicate: true, messageId: existing.id, verdict: PASS };

    const check = await buildCheck(db, now, req);
    // First lock: a reply from the agent must be exactly what its approved parts spell.
    // Second lock: the word rules, as before.
    const wordRules = checkOutgoing(check);
    const notFromParts = await partsProblem(db, req);
    const verdict: Verdict = notFromParts ? { allowed: false, violations: [{ code: 'NOT_BUILT_FROM_PARTS', detail: notFromParts }, ...wordRules.violations] } : wordRules;
    if (!verdict.allowed) {
      await db.query('INSERT INTO blocked_drafts (conversation_id, in_reply_to, body, violations, at) VALUES ($1, $2, $3, $4::jsonb, $5)', [req.conversationId, req.inReplyTo, req.body, json(verdict.violations), ts(now)]);
      return { sent: false, duplicate: false, messageId: null, verdict };
    }

    const conv = await getConversation(db, req.conversationId);
    const job = await getJob(db, conv.job_id);
    const student = await getStudent(db, job.student_id);
    const id = newId('msg');
    const inserted = await db.query<{ id: string }>(
      `INSERT INTO messages (id, conversation_id, direction, author, kind, from_address, to_address, body, in_reply_to, idempotency_key, status, at)
       VALUES ($1, $2, 'out', $3, $4, $5, $6, $7, $8, $9, 'sent', $10)
       ON CONFLICT (idempotency_key) DO NOTHING RETURNING id`,
      [id, conv.id, req.author, req.kind, student.email, conv.counterpart_address, req.body, req.inReplyTo, req.key, ts(now)],
    );
    if (inserted.length === 0) return { sent: false, duplicate: true, messageId: null, verdict: PASS };

    // Email goes through the email adapter. On a link, the page shows the stored message.
    if (job.channel === 'email') {
      await ctx.email.deliver(db, { key: req.key, messageId: id, to: conv.counterpart_address, replyTo: [student.email, conv.inbound_address], body: req.body, at: now });
    }
    return { sent: true, duplicate: false, messageId: id, verdict };
  });
}
