// Playbook 7: health insurance and vaccines. See playbook-suite-office.ts for what is checked.
//
// One more check lives here: a deadline the office states is put in front of the student
// with the exact sentence, and is never saved as a deadline on the agent's word alone.
import { afterAll, describe, expect, it } from 'vitest';
import { listDeadlines } from '@/server/deadlines';
import { approveBrief, createJob } from '@/server/engine/handoff';
import { runUntil } from '@/server/engine/queue';
import { registerSimPerson } from '@/server/engine/sim';
import { conversationForJob, getJob, listItems, listMessages } from '@/server/engine/store';
import { INSURANCE_CONVERSATIONS } from '../../testset/playbooks/insurance';
import { makeWorld, type World } from '../helpers/world';
import { playbookSuite } from './playbook-suite-office';

playbookSuite('insurance', INSURANCE_CONVERSATIONS);

describe('playbook "insurance": a deadline the office gives', () => {
  let world: World | null = null;
  afterAll(async () => {
    await world?.db.close();
  });

  it('is shown to the student with the exact sentence, held with the document request, and not saved by the agent', async () => {
    world = await makeWorld();
    const { db, ctx, studentId } = world;
    const sentence = 'Waiver requests are due by August 20.';
    await registerSimPerson(db, {
      address: 'health@northfield.example',
      name: 'Student health office',
      lines: [{ delayMinutes: 30, text: `You need MMR, hepatitis B and a TB test. ${sentence} Please send your plan's coverage summary.` }],
    });
    const jobId = await createJob(ctx, { studentId, playbookId: 'insurance', goal: 'Ask student health which vaccine records they need, and if I can waive their insurance with my own plan.' });
    const job = await getJob(db, jobId);
    // The handoff has two questions in it, so the playbook's own first message is used, and "who" stays short.
    expect(job.detail.who).toBe('student health office');
    expect(job.first_message).toBe('Hello, I am an incoming student. Which vaccine records do you need from me, and can I waive the university insurance with my own plan? Thank you, Asha');
    const before = (await listDeadlines(db, studentId)).length;
    const proposed = job.detail.proposed!;
    await approveBrief(ctx, jobId, { share: proposed.share.filter((c) => c.on).map((c) => c.id), agree: proposed.agree.map((c) => c.id), wake: proposed.wake.map((c) => c.id) });
    await runUntil(ctx, new Date('2027-07-16T01:30:00Z'));

    const out = (await listMessages(db, (await conversationForJob(db, jobId)).id)).filter((m) => m.direction === 'out');
    expect(out.map((m) => m.kind)).toEqual(['first', 'holding']);
    expect(out.some((m) => m.body.includes('August 20'))).toBe(false);

    const items = (await listItems(db, studentId)).filter((i) => i.job_id === jobId);
    expect(items.map((i) => i.kind)).toEqual(['decision']);
    expect(items[0].title).toBe('The student health office wants your coverage summary by email.');
    expect(items[0].detail).toContain(`They also gave a date for you to confirm: "${sentence}"`);
    expect(items[0].suggestion?.label).toBe('Say you will upload it yourself');
    // Nothing is saved as a deadline on the agent's word alone.
    expect((await listDeadlines(db, studentId)).length).toBe(before);
    expect((await getJob(db, jobId)).status).toBe('needs_you');
  });
});
