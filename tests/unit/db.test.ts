import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { json, openDb, ts, type Db } from '@/server/db/client';
import { SCHEMA_VERSION } from '@/server/db/schema';

let db: Db;

beforeAll(async () => {
  db = await openDb();
});

afterAll(async () => {
  await db.close();
});

describe('database', () => {
  it('creates the tables and records the schema version', async () => {
    const v = await db.one<{ value: string }>("SELECT value FROM meta WHERE key = 'schema_version'");
    expect(v?.value).toBe(SCHEMA_VERSION);
    const tables = await db.query<{ table_name: string }>("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'");
    const names = tables.map((t) => t.table_name);
    for (const t of ['students', 'facts', 'jobs', 'plan_versions', 'conversations', 'messages', 'outbox', 'decision_log', 'queue', 'control', 'links', 'link_visitors', 'deadlines']) {
      expect(names, t).toContain(t);
    }
  });

  it('starts with stop everything switched off', async () => {
    const c = await db.one<{ stop_all: boolean }>('SELECT stop_all FROM control WHERE id = 1');
    expect(c?.stop_all).toBe(false);
  });

  it('stores and returns JSON and times', async () => {
    const at = new Date('2027-07-15T16:00:00Z');
    await db.query(
      `INSERT INTO students (id, first_name, full_name, email, home_tz, home_city, their_tz, their_city, created_at)
       VALUES ('s1', 'Asha', 'Asha Rao', 'asha@student.example', 'Asia/Kolkata', 'Mumbai', 'America/New_York', 'New York', $1)`,
      [ts(at)],
    );
    await db.query(`INSERT INTO facts (student_id, key, label, value, sensitivity, aliases, saved_at) VALUES ('s1', 'arrival', 'Arrival date', 'August 10', 'normal', $1::jsonb, $2)`, [json(['Aug 10']), ts(at)]);
    const f = await db.one<{ aliases: string[]; saved_at: Date }>("SELECT aliases, saved_at FROM facts WHERE student_id = 's1'");
    expect(f?.aliases).toEqual(['Aug 10']);
    expect(new Date(f!.saved_at).toISOString()).toBe(at.toISOString());
  });

  it('refuses a second message with the same send key', async () => {
    const at = ts(new Date('2027-07-15T16:00:00Z'));
    await db.query(`INSERT INTO jobs (id, student_id, playbook_id, title, goal, channel, status, created_at, updated_at) VALUES ('j1', 's1', 'university-office', 'Registrar', 'Ask', 'email', 'running', $1, $1)`, [at]);
    await db.query(`INSERT INTO conversations (id, job_id, counterpart_name, counterpart_address, inbound_address, created_at) VALUES ('c1', 'j1', 'Registrar', 'r@x.example', 'in-1@night-shift.example', $1)`, [at]);
    const insert = () =>
      db.query<{ id: string }>(
        `INSERT INTO messages (id, conversation_id, direction, author, kind, from_address, to_address, body, idempotency_key, status, at)
         VALUES ($1, 'c1', 'out', 'assistant', 'reply', 'a@x.example', 'r@x.example', 'Hello', 'c1:reply:m0', 'sent', $2)
         ON CONFLICT (idempotency_key) DO NOTHING RETURNING id`,
        [`m-${Math.random()}`, at],
      );
    expect(await insert()).toHaveLength(1);
    expect(await insert()).toHaveLength(0);
    const n = await db.one<{ n: number }>("SELECT COUNT(*)::int AS n FROM messages WHERE conversation_id = 'c1'");
    expect(n?.n).toBe(1);
  });

  it('rolls back everything in a failed transaction', async () => {
    await expect(
      db.tx(async (t) => {
        await t.query("UPDATE control SET stop_all = TRUE WHERE id = 1");
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    const c = await db.one<{ stop_all: boolean }>('SELECT stop_all FROM control WHERE id = 1');
    expect(c?.stop_all).toBe(false);
  });

  it('refuses a status that is not one of the allowed ones', async () => {
    await expect(db.query("UPDATE jobs SET status = 'whatever' WHERE id = 'j1'")).rejects.toThrow();
  });
});
