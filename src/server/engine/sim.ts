// Simulated people: the local test version of "email in".
//
// Each simulated person has a script: a list of messages they send, one after
// another. The first goes out some minutes after the student's first message.
// Each later one goes out some minutes after the agent has dealt with the one
// before. A line can come from a different address, to play a stranger who
// joins the thread. Nothing here is a real person and no email is sent.
import { json, type Db } from '../db/client';
import { enqueue } from './queue';
import { type ConversationRow, type Ctx } from './store';

export type SimLine = {
  /** Minutes after the trigger (the first message, or the handling of the line before). */
  delayMinutes: number;
  text: string;
  /** Leave empty for the person's own address. Set it to play an unknown sender. */
  from?: string;
  /** "student": wait until the student has answered in their own words (for example in the morning). */
  waitFor?: 'student';
};

export type SimPerson = { address: string; name: string; lines: SimLine[] };

export const SIM_SCHEMA = `
CREATE TABLE IF NOT EXISTS sim_people (
  address TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  lines JSONB NOT NULL
);
`;

export async function registerSimPerson(db: Db, person: SimPerson): Promise<void> {
  await db.query('INSERT INTO sim_people (address, name, lines) VALUES ($1, $2, $3::jsonb) ON CONFLICT (address) DO UPDATE SET name = EXCLUDED.name, lines = EXCLUDED.lines', [person.address.toLowerCase(), person.name, json(person.lines)]);
}

async function personFor(db: Db, conv: ConversationRow): Promise<SimPerson | null> {
  const row = await db.one<{ address: string; name: string; lines: SimLine[] }>('SELECT address, name, lines FROM sim_people WHERE address = $1', [conv.counterpart_address.toLowerCase()]);
  return row ? { address: row.address, name: row.name, lines: row.lines } : null;
}

async function scheduleLine(ctx: Ctx, conv: ConversationRow, person: SimPerson, index: number): Promise<void> {
  const line = person.lines[index];
  if (!line) return;
  const now = ctx.clock.now();
  await enqueue(ctx.db, {
    kind: 'inbound',
    runAt: new Date(now.getTime() + line.delayMinutes * 60_000),
    payload: { conversationId: conv.id, from: line.from ?? person.address, body: line.text, key: `sim:${conv.id}:${index}`, simLine: index },
    key: `sim:${conv.id}:${index}`,
    now,
  });
}

/** Called when the student's first message has gone out. */
export async function scheduleSimAfterFirst(ctx: Ctx, conv: ConversationRow): Promise<void> {
  const person = await personFor(ctx.db, conv);
  if (!person || person.lines.length === 0) return;
  if (person.lines[0].waitFor === 'student') return;
  await scheduleLine(ctx, conv, person, 0);
}

/** Called when the agent has finished dealing with one of the person's messages. */
export async function scheduleNextSimLine(ctx: Ctx, conv: ConversationRow, handledIndex: number): Promise<void> {
  const person = await personFor(ctx.db, conv);
  const next = person?.lines[handledIndex + 1];
  if (!person || !next || next.waitFor === 'student') return;
  await scheduleLine(ctx, conv, person, handledIndex + 1);
}

/** Called when the student sends a message in their own words. Releases the next line that was waiting for that. */
export async function scheduleSimAfterStudent(ctx: Ctx, conv: ConversationRow): Promise<void> {
  const person = await personFor(ctx.db, conv);
  if (!person) return;
  const fired = await ctx.db.query<{ dedupe_key: string }>('SELECT dedupe_key FROM queue WHERE dedupe_key LIKE $1', [`sim:${conv.id}:%`]);
  const done = new Set(fired.map((f) => Number(f.dedupe_key.split(':').pop())));
  const index = person.lines.findIndex((l, i) => !done.has(i));
  if (index >= 0 && person.lines[index].waitFor === 'student') await scheduleLine(ctx, conv, person, index);
}
