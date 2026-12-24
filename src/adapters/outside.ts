// Outside services other than the model, each behind an interface with a local test version.
// Nothing here talks to the internet. Real versions (Gmail, an inbound email provider,
// a web fetcher, a push service) are for a later night.
import type { OfficeHours } from '@/core/time';
import { findSampleBranch } from '@/server/banks/directory';
import { json, ts, type Db } from '@/server/db/client';
import { getPlaybook } from '@/server/playbooks';

// ---- Email out ----

export type OutgoingEmail = {
  /** The send key. Delivering the same key twice must have no effect. */
  key: string;
  messageId: string;
  to: string;
  /** The student's own address and the private address for this one conversation. */
  replyTo: string[];
  body: string;
  at: Date;
};

export interface EmailOut {
  /** Must be safe to call twice with the same key. */
  deliver(db: Db, mail: OutgoingEmail): Promise<void>;
}

/** The local test version: "delivers" into the outbox table. No email leaves this computer. */
export class LocalOutbox implements EmailOut {
  async deliver(db: Db, mail: OutgoingEmail): Promise<void> {
    await db.query(
      `INSERT INTO outbox (idempotency_key, message_id, to_address, reply_to, body, at)
       VALUES ($1, $2, $3, $4::jsonb, $5, $6)
       ON CONFLICT (idempotency_key) DO NOTHING`,
      [mail.key, mail.messageId, mail.to, json(mail.replyTo), mail.body, ts(mail.at)],
    );
  }
}

// ---- Email in ----

export type InboundEmail = {
  /** The private address the reply was sent to. It identifies the conversation. */
  toAddress: string;
  from: string;
  body: string;
  /** The provider's id for this delivery, so a repeated webhook is handled once. */
  deliveryId: string;
};

export interface EmailIn {
  /** True when the webhook really came from the provider. */
  verify(signature: string, rawBody: string): boolean;
  parse(rawBody: string): InboundEmail;
}

// ---- Web lookups ----

export type Contact = {
  name: string;
  address: string;
  hours: OfficeHours;
  sourceTitle: string;
  sourceUrl: string;
  /** True when this is invented sample data, not something read from a real page. */
  sample: boolean;
};

export interface WebLookup {
  findContact(input: { playbookId: string; goal: string; theirTz: string }): Promise<Contact | null>;
}

/** The local test version: a few invented offices. Every one is marked as a sample. */
export class SampleLookup implements WebLookup {
  async findContact(input: { playbookId: string; goal: string; theirTz: string }): Promise<Contact | null> {
    const weekdays: OfficeHours = { tz: input.theirTz, days: [1, 2, 3, 4, 5], open: '09:00', close: '17:00' };
    const goal = input.goal.toLowerCase();
    if (input.playbookId === 'university-office') {
      const name = goal.includes('graduate office') ? 'Graduate office' : goal.includes('housing') ? 'Housing office' : 'Registrar';
      const local = name.toLowerCase().split(' ')[0];
      return {
        name,
        address: `${local}@northfield.example`,
        hours: weekdays,
        sourceTitle: `Northfield University, ${name} contact page (sample)`,
        sourceUrl: `https://www.northfield.example/${local}/contact`,
        sample: true,
      };
    }
    if (input.playbookId === 'bank') {
      // A question about a named sample bank goes to that bank's branch, not to the first one.
      const named = findSampleBranch(input.goal);
      if (named) return { ...named, hours: weekdays, sample: true };
      return {
        name: 'Harbor Street Bank',
        address: 'brooklyn@harborstreetbank.example',
        hours: weekdays,
        sourceTitle: 'Harbor Street Bank, Downtown Brooklyn branch page (sample)',
        sourceUrl: 'https://www.harborstreetbank.example/branches/downtown-brooklyn',
        sample: true,
      };
    }
    // Other playbooks name their own invented contact in their settings file.
    const sample = getPlaybook(input.playbookId).sample?.contact;
    if (sample) return { ...sample, hours: weekdays, sample: true };
    return null;
  }
}

// ---- Waking the student ----

export interface Notifier {
  wake(db: Db, input: { jobId: string; reason: string; at: Date }): Promise<void>;
}

/** The local test version: records the wake-up. Nothing rings. */
export class LocalNotifier implements Notifier {
  async wake(db: Db, input: { jobId: string; reason: string; at: Date }): Promise<void> {
    await db.query('INSERT INTO wake_events (job_id, at, reason) VALUES ($1, $2, $3)', [input.jobId, ts(input.at), input.reason]);
  }
}
