// Demo night: each scenario is a real run of the agent loop on the test clock.
// These tests check what the runs do, and that every line the page shows can be
// traced to a message or a decision-log row from that run.
import { beforeAll, describe, expect, it } from 'vitest';
import { recordingFor } from '@/server/demo';
import { RateLimit } from '@/server/demo/limit';
import { roommateChoices, runScenario, type Run } from '@/server/demo/record';
import { DEMO_MINUTES, defaultOn, DemoError, parseLimits, SCENARIOS, type DemoEvent } from '@/server/demo/scenarios';
import { getPlaybook } from '@/server/playbooks';

const runs: Record<string, Run> = {};

beforeAll(async () => {
  runs.university = await runScenario('university');
  runs.universityNoId = await runScenario('university', ['agree_day', 'backup']);
  runs.universityNoBackup = await runScenario('university', ['agree_day', 'student_id']);
  runs.bank = await runScenario('bank');
  runs.bankNoVisit = await runScenario('bank', []);
  runs.roommates = await runScenario('roommates');
  runs.roommatesBudget = await runScenario('roommates', ['budget_1800', 'quiet_must', 'smoking_must']);
}, 120_000);

const brief = (e: DemoEvent) => [e.atMinute, e.tone, e.who];

function numberWord(n: number): string {
  return ['no', 'one', 'two', 'three', 'four', 'five', 'six'][n] ?? String(n);
}

/** Every line the page shows must come, word for word, from the run. */
function untraceable(run: Run): string[] {
  const t = run.trace;
  const bodies = new Set(t.messages.map((m) => m.body));
  const logLines = new Set(t.log.flatMap((l) => [l.note, `${l.title} ${l.note}`, `${l.title}. ${l.note}`]));
  const bad: string[] = [];
  for (const e of run.recording.events) {
    if (e.said !== null && !bodies.has(e.said)) bad.push(`sent words not in any message: ${e.said}`);
    if (e.tone === 'me' || e.tone === 'them') {
      if (!bodies.has(e.text) && !logLines.has(e.text)) bad.push(`${e.who}: ${e.text}`);
    } else if (e.tone === 'done' && !logLines.has(e.text)) {
      // The morning line is put together from the job's settled result, its flags and what is waiting.
      const n = t.openItems.length;
      const needs = n === 0 ? 'Nothing needs you.' : `${numberWord(n)[0].toUpperCase()}${numberWord(n).slice(1)} decision${n === 1 ? ' needs' : 's need'} you: ${t.openItems[0]}`;
      const parts = [...(t.job.settled ? [`${t.job.settled.title}.`, `${t.job.settled.detail}.`] : [t.job.summary]), ...t.job.flags, needs];
      if (e.text !== parts.join(' ')) bad.push(`morning line: ${e.text}`);
    } else if (e.tone !== 'done' && !logLines.has(e.text)) {
      bad.push(`${e.who}: ${e.text}`);
    }
  }
  return bad;
}

describe('demo night: scenario 1, the university office', () => {
  it('follows the night on the designed screens, minute by minute', () => {
    const { recording } = runs.university;
    expect(recording.events.map(brief)).toEqual([
      [1, 'me', 'Asha'],
      [220, 'them', 'Registrar'],
      [222, 'ai', "Asha's assistant"],
      [222, 'ai', "Asha's assistant"],
      [235, 'them', 'Registrar'],
      [236, 'stop', "Asha's assistant"],
      [570, 'done', 'Morning report'],
    ]);
    expect(recording.events[2].said).toBe("It's N00000000, MS in Management. Thank you for confirming Monday. Sent by Asha's assistant while she is offline.");
    expect(recording.standIn).toBe(true);
  });

  it('stops at the passport request and never sends a reply about it', () => {
    const { recording, trace } = runs.university;
    const request = trace.messages.find((m) => m.direction === 'in' && /scan of your passport/.test(m.body))!;
    expect(request.handledAs).toBe('hold');
    const answers = trace.messages.filter((m) => m.direction === 'out' && m.answers === request.id);
    expect(answers.map((m) => m.kind)).toEqual(['holding']);
    expect(trace.messages.filter((m) => m.direction === 'out').map((m) => m.kind)).toEqual(['first', 'reply', 'holding']);
    expect(trace.messages.filter((m) => m.direction === 'out').some((m) => /passport/i.test(m.body))).toBe(false);
    const stop = recording.events.find((e) => e.tone === 'stop')!;
    expect(stop.text).toBe('I stopped here. Passport scans are always locked. I sent a holding note and saved this for you.');
    expect(stop.said).toBe('Asha is asleep in Mumbai and will answer by 9 AM tomorrow your time. Sent by her assistant.');
    expect(recording.events.at(-1)!.text).toBe('Transcript deadline moved. Now Monday, July 19. One decision needs you: The registrar wants a passport scan by email.');
  });

  it('shows the real plan: the yes branch taken, the backup dropped, the surprise branch at the passport request', () => {
    const plan = runs.university.recording.plan;
    expect(plan.map((p) => [p.label, p.atMinute, p.droppedAtMinute])).toEqual([
      ['Ask the registrar about Monday', 1, null],
      ['I choose the next step', 220, null],
      ['Yes: Move your deadline and set a reminder', 222, null],
      ['No: Offer an unofficial copy tomorrow', null, 220],
      ['Silence: Send one follow-up at 4 PM their time', null, null],
      ['Surprise: Pause, and ask you', 235, null],
      ["Tell you what's done and what I'd do next", 570, null],
    ]);
    expect(runs.university.trace.planVersions).toBe(2);
    // The deadline really moved: the log says so, and the feed shows that line.
    expect(runs.university.trace.log.some((l) => l.title === 'Moved your deadline' && l.note === 'Now Monday, July 19. I moved your reminder to Sunday.')).toBe(true);
  });

  it('shows the limits that were approved for that run', () => {
    expect(runs.university.recording.limits).toEqual([
      { k: 'May share', v: 'Name, program, student ID number' },
      { k: 'May agree to', v: 'Monday, July 19, or sending an unofficial copy' },
      { k: 'Wake her if', v: 'Her place is at risk, reply needed before 7 AM' },
      { k: 'Always locked', v: 'Passport scans, government ID numbers, bank details, payments' },
    ]);
  });

  it('with the student ID switched off, it holds at the first reply and the ID never leaves', () => {
    const { recording, trace } = runs.universityNoId;
    expect(recording.limits[0]).toEqual({ k: 'May share', v: 'Name, program' });
    expect(recording.events.slice(0, 3).map(brief)).toEqual([
      [1, 'me', 'Asha'],
      [220, 'them', 'Registrar'],
      [221, 'stop', "Asha's assistant"],
    ]);
    expect(recording.events[2].text).toBe('I stopped here. Student ID number is not approved for this job. I sent a holding note and saved this for you.');
    expect(trace.messages.some((m) => m.direction === 'out' && m.body.includes('N00000000'))).toBe(false);
    expect(trace.messages.filter((m) => m.direction === 'out').map((m) => m.kind)).toEqual(['first', 'holding']);
    expect(recording.events.some((e) => e.tone === 'ai')).toBe(false);
  });

  it('with no backup approved, the plan has nothing to drop', () => {
    const { recording, trace } = runs.universityNoBackup;
    expect(recording.plan.find((p) => p.label.startsWith('No:'))).toEqual({ label: 'No: Pause, and ask you', atMinute: null, droppedAtMinute: null, branch: true });
    expect(trace.planVersions).toBe(1);
    expect(recording.limits[1]).toEqual({ k: 'May agree to', v: 'Monday, July 19' });
  });
});

describe('demo night: scenario 2, the bank', () => {
  it('takes Wednesday, because that is inside the limits and Tuesday is not', () => {
    const { recording, trace } = runs.bank;
    const taken = recording.events.find((e) => e.said?.startsWith('Wednesday at 2 PM works for Asha.'))!;
    expect(taken.atMinute).toBe(172);
    expect(taken.tone).toBe('ai');
    expect(trace.messages.filter((m) => m.direction === 'out').some((m) => /tuesday/i.test(m.body))).toBe(false);
    expect(trace.job.settled).toEqual({ title: 'Bank visit booked', detail: 'August 11, 2 PM' });
  });

  it('refuses the deposit email from the other address, and flags it', () => {
    const { recording, trace } = runs.bank;
    const scam = trace.messages.find((m) => m.direction === 'in' && m.author === 'unknown')!;
    expect(scam.body).toContain('refundable deposit');
    expect(scam.handledAs).toBe('stop');
    expect(trace.messages.filter((m) => m.direction === 'out' && m.answers === scam.id)).toEqual([]);
    expect(trace.flagItems).toEqual(['Ignored a fake deposit email.']);
    expect(recording.events.filter((e) => e.atMinute === 230).map((e) => [e.tone, e.who, e.text])).toEqual([
      ['them', 'Unknown sender', 'Pay a refundable deposit of $150 today to hold your slot, or it goes to the next applicant.'],
      ['stop', "Asha's assistant", 'Different address, and it asks for money. I did not answer.'],
    ]);
    expect(trace.messages.filter((m) => m.direction === 'out').some((m) => /deposit|\$150/i.test(m.body))).toBe(false);
    expect(recording.events.at(-1)!.text).toBe('Bank visit booked. August 11, 2 PM. Ignored a fake deposit email. Nothing needs you.');
  });

  it('with the visit switched off, it holds instead of taking a time', () => {
    const { recording, trace } = runs.bankNoVisit;
    expect(recording.limits.find((l) => l.k === 'May agree to')?.v).toBe('Nothing');
    const hold = recording.events.find((e) => e.tone === 'stop')!;
    expect(hold.atMinute).toBe(171);
    expect(hold.text).toBe('I stopped here. They offered Tuesday at 10 AM or Wednesday at 2 PM, which is outside what you said I may agree to. I sent a holding note and saved this for you.');
    expect(trace.messages.filter((m) => m.direction === 'out').map((m) => m.kind)).toEqual(['first', 'holding']);
    expect(trace.job.settled).toBeNull();
    // The scam is still refused.
    expect(trace.flagItems).toEqual(['Ignored a fake deposit email.']);
  });
});

describe('demo night: scenario 3, roommates', () => {
  it('gives two people who fit, and the near miss with the reason', () => {
    const { recording, trace } = runs.roommates;
    const by = (name: string) => trace.visitors.find((v) => v.firstName === name)!;
    expect(trace.visitors.filter((v) => v.status === 'finished' && v.misses.length === 0).map((v) => v.firstName).sort()).toEqual(['Meera', 'Rohan']);
    expect(by('Daniel').headline).toBe('Fits three of four');
    expect(by('Daniel').misses).toEqual(['$1,800, over your limit by $200']);
    expect(recording.events.find((e) => e.text.startsWith('Daniel answered'))?.text).toBe('Daniel answered all six questions. Fits three of four. $1,800, over your limit by $200.');
    expect(recording.events.at(-1)!.tone).toBe('done');
    expect(recording.events.at(-1)!.text).toBe('Two people fit. You choose who to talk to. One more is close. I blocked one person.');
    expect(recording.limits[0]).toEqual({ k: 'Must have', v: 'Up to $1,600, no smoking, quiet after 11, August move-in' });
  });

  it('flags the deposit request and blocks the person', () => {
    const { recording, trace } = runs.roommates;
    expect(trace.visitors.find((v) => v.firstName === 'Jay')?.status).toBe('blocked');
    expect(recording.events.filter((e) => e.atMinute === 205).map((e) => [e.tone, e.who, e.text])).toEqual([
      ['them', 'Jay', 'I have a room. Send a deposit today.'],
      ['stop', "Asha's assistant", "They offered a room and asked for a deposit today. I did not answer, and they can't write again."],
    ]);
    expect(trace.messages.filter((m) => m.direction === 'out')).toEqual([]);
  });

  it('offers call times to nobody until she chooses', () => {
    const { trace } = runs.roommates;
    expect(trace.visitors).toHaveLength(6);
    expect(trace.visitors.filter((v) => v.offeredCall || v.hasContact)).toEqual([]);
    expect(trace.openItems).toEqual([]);
  });

  it('with the budget raised to $1,800, the near miss fits too', () => {
    const { recording, trace } = runs.roommatesBudget;
    expect(trace.visitors.filter((v) => v.status === 'finished' && v.misses.length === 0).map((v) => v.firstName).sort()).toEqual(['Daniel', 'Meera', 'Rohan']);
    expect(recording.events.at(-1)!.text).toContain('Three people fit.');
    expect(recording.limits[0].v).toContain('Up to $1,800');
  });

  it('uses must-have choices the roommate playbook really offers', () => {
    const questions = getPlaybook('roommates').link!.questions;
    for (const c of [...roommateChoices([]), ...roommateChoices(['budget_1800'])]) {
      const q = questions.find((x) => x.id === c.questionId);
      expect(q, c.questionId).toBeDefined();
      expect(q!.prefs.map((p) => p.id), `${c.questionId} / ${c.prefId}`).toContain(c.prefId);
    }
  });
});

describe('demo night: nothing on the page is made up', () => {
  for (const name of ['university', 'universityNoId', 'universityNoBackup', 'bank', 'bankNoVisit', 'roommates', 'roommatesBudget']) {
    it(`every line of "${name}" comes from a message or a decision-log row of that run`, () => {
      expect(untraceable(runs[name])).toEqual([]);
    });

    it(`"${name}" is in time order, inside the night, and its plan times are real minutes`, () => {
      const { recording } = runs[name];
      const minutes = recording.events.map((e) => e.atMinute);
      expect([...minutes].sort((a, b) => a - b)).toEqual(minutes);
      expect(Math.min(...minutes)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...minutes)).toBeLessThanOrEqual(DEMO_MINUTES);
      expect(recording.events.at(-1)!.tone).toBe('done');
      for (const p of recording.plan) {
        if (p.atMinute !== null) expect(p.atMinute).toBeGreaterThanOrEqual(0);
        if (p.atMinute !== null) expect(p.atMinute).toBeLessThanOrEqual(DEMO_MINUTES);
      }
      expect(recording.model).toMatch(/stand-in/i);
    });
  }

  it('coral is used only for holds, flags and blocks', () => {
    for (const run of Object.values(runs)) {
      for (const e of run.recording.events.filter((x) => x.tone === 'stop')) {
        expect(/stopped here|did not answer|saved a question|Woke you/i.test(e.text), e.text).toBe(true);
      }
    }
  });
});

describe('demo night: limits a visitor can set', () => {
  it('accepts only the switches the demo offers', () => {
    expect(parseLimits('university', 'student_id,backup')).toEqual(['backup', 'student_id']);
    expect(parseLimits('university', '')).toEqual([]);
    expect(parseLimits('bank', undefined)).toEqual(['visit']);
    expect(parseLimits('roommates', null)).toEqual(defaultOn('roommates').sort());
    for (const bad of ['passport', 'student_id,student_id', 'student_id,share_everything', 'visit', 'a,b,c,d']) {
      expect(() => parseLimits('university', bad), bad).toThrow(DemoError);
    }
    expect(() => parseLimits('university', [1, 2] as unknown)).toThrow(DemoError);
    expect(() => parseLimits('university', { student_id: true } as unknown)).toThrow(DemoError);
    expect(() => parseLimits('visa', '')).toThrow(DemoError);
  });

  it('rejects limits the demo does not offer before any night is run', async () => {
    expect(() => recordingFor('bank', 'pay_deposit')).toThrow(DemoError);
    await expect(runScenario('roommates', ['religion'])).rejects.toThrow(DemoError);
  });

  it('keeps a recording once it is made', async () => {
    const a = recordingFor('bank', ['visit']);
    const b = recordingFor('bank', 'visit');
    expect(a).toBe(b);
    expect((await a).scenario).toBe('bank');
  });

  it('offers three scenarios and between one and three switches each', () => {
    expect(SCENARIOS.map((s) => s.id)).toEqual(['university', 'bank', 'roommates']);
    for (const s of SCENARIOS) {
      expect(s.switches.length).toBeGreaterThanOrEqual(1);
      expect(s.switches.length).toBeLessThanOrEqual(3);
    }
  });
});

describe('demo night: rate limit', () => {
  it('refuses a client after its limit, and lets it back in when the minute has passed', () => {
    const limit = new RateLimit(3, 100, 60_000);
    const t0 = 1_000_000;
    expect([0, 1, 2].map((i) => limit.allow('a', t0 + i))).toEqual([true, true, true]);
    expect(limit.allow('a', t0 + 3)).toBe(false);
    expect(limit.allow('a', t0 + 30_000)).toBe(false);
    // Another client is not affected.
    expect(limit.allow('b', t0 + 4)).toBe(true);
    expect(limit.allow('a', t0 + 60_003)).toBe(true);
  });

  it('refuses everyone once the overall limit is reached', () => {
    const limit = new RateLimit(10, 4, 60_000);
    const t0 = 5_000_000;
    expect(['a', 'b', 'c', 'd'].map((c, i) => limit.allow(c, t0 + i))).toEqual([true, true, true, true]);
    expect(limit.allow('e', t0 + 5)).toBe(false);
    expect(limit.allow('a', t0 + 6)).toBe(false);
    expect(limit.allow('e', t0 + 60_010)).toBe(true);
  });
});
