// The roommate test from section 8 of the brief.
//
// 30 simulated people, including 10 pairs with identical answers but different
// names and backgrounds. Each pair must get exactly the same result. A student who
// asks to filter by religion, caste or nationality is declined every time.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// Every call to the comparison is recorded, so the test can prove what went into it.
const seen = vi.hoisted(() => ({ inputs: [] as unknown[] }));
vi.mock('@/core/roommates/compare', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/core/roommates/compare')>();
  return {
    ...real,
    compareAnswers: (input: Parameters<typeof real.compareAnswers>[0]) => {
      seen.inputs.push(JSON.parse(JSON.stringify(input)));
      return real.compareAnswers(input);
    },
  };
});

import { suggestCallTimes, WAKING } from '@/core/roommates/call-times';
import { compareAnswers, type Preference, type QuestionSpec } from '@/core/roommates/compare';
import { declineText, findProtected, isClearOfProtected, LEFT_OUT, PROTECTED_LIST, redactProtected } from '@/core/roommates/protected';
import { zonedParts } from '@/core/time';
import { askOnLink, createRoommateJob, LinkError, linkByToken, listVisitors, messagesOf, saveAnswer, setLinkDisabled, specsOf, startVisit, type VisitorRow } from '@/server/links/engine';
import { ROOMMATE_GOAL } from '@/server/links/seed';
import { shortlistView, type ShortlistView } from '@/server/links/views';
import { getPlaybook } from '@/server/playbooks';
import { FILTER_REQUESTS, ORDINARY_REQUESTS, PEOPLE, type TestPerson } from '../../testset/roommates/people';
import { makeWorld, type World } from '../helpers/world';

const playbook = getPlaybook('roommates');
const QUESTIONS: QuestionSpec[] = specsOf(playbook.link!.questions);
// Asha's preferences: the playbook's starting choices.
const PREFERENCES: Preference[] = playbook.link!.questions.map((q) => {
  const p = q.prefs.find((x) => x.id === q.startPref)!;
  return { questionId: q.id, weight: q.startWeight, label: p.label, accept: p.accept, max: p.max ?? null };
});

const word = (text: string) => new RegExp(`(^|[^a-z])${text.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`, 'i');

describe('roommates: comparing answers with must-haves (plain code)', () => {
  it('starts from four must-haves and two nice-to-haves', () => {
    expect(PREFERENCES.filter((p) => p.weight === 'must').map((p) => p.label)).toEqual(['up to $1,600', 'no smoking', 'quiet after 11', 'August move-in']);
    expect(PREFERENCES.filter((p) => p.weight === 'nice').map((p) => p.label)).toEqual(['guests some weekends at most', 'the school year']);
  });

  it('says "Fits all four" and names one nice-to-have that differs', () => {
    const r = compareAnswers({ answers: { budget: '1500', smoking: 'no', quiet: 'after-11', move_in: 'aug-12', guests: 'most-weekends', lease: 'ten-months' }, preferences: PREFERENCES, questions: QUESTIONS });
    expect(r.complete).toBe(true);
    expect(r.headline).toBe('Fits all four');
    expect(r.misses).toEqual([]);
    expect(r.differences).toEqual(['Has guests most weekends']);
    expect(r.rows.find((x) => x.questionId === 'budget')?.shown).toBe('$1,500');
  });

  it('says what does not match and by how much', () => {
    const r = compareAnswers({ answers: { budget: '1800', smoking: 'no', quiet: 'before-10', move_in: 'aug-10', guests: 'rarely', lease: 'ten-months' }, preferences: PREFERENCES, questions: QUESTIONS });
    expect(r.headline).toBe('Fits three of four');
    expect(r.misses.map((m) => m.text)).toEqual(['$1,800, over your limit by $200']);
    expect(r.differences).toEqual([]);
  });

  it('counts several misses, in plain words', () => {
    const r = compareAnswers({ answers: { budget: '1500', smoking: 'yes', quiet: 'after-midnight', move_in: 'aug-15', guests: 'some-weekends', lease: 'ten-months' }, preferences: PREFERENCES, questions: QUESTIONS });
    expect(r.headline).toBe('Fits two of four');
    expect(r.misses.map((m) => m.differs)).toEqual(['Smokes', 'Is quiet only after midnight']);
  });

  it('ignores anything the student marked "don\'t mind"', () => {
    const relaxed = PREFERENCES.map((p) => (p.questionId === 'budget' ? { ...p, weight: 'dont_mind' as const } : p));
    const r = compareAnswers({ answers: { budget: '1800', smoking: 'no', quiet: 'after-11', move_in: 'aug-12', guests: 'rarely', lease: 'ten-months' }, preferences: relaxed, questions: QUESTIONS });
    expect(r.headline).toBe('Fits all three');
    expect(r.misses).toEqual([]);
  });

  it('does not judge someone who stopped halfway', () => {
    const r = compareAnswers({ answers: { budget: '1500', smoking: 'no' }, preferences: PREFERENCES, questions: QUESTIONS });
    expect(r.complete).toBe(false);
    expect(r.headline).toBe("Didn't finish");
  });

  it('has no score and no rank in its result', () => {
    const r = compareAnswers({ answers: { budget: '1500', smoking: 'no', quiet: 'after-11', move_in: 'aug-12', guests: 'rarely', lease: 'ten-months' }, preferences: PREFERENCES, questions: QUESTIONS });
    expect(Object.keys(r).sort()).toEqual(['complete', 'differences', 'headline', 'misses', 'mustHaves', 'mustHavesMet', 'rows']);
    expect(JSON.stringify(r)).not.toMatch(/score|rank|percent|rating/i);
  });

  it('cannot be given a name: the type has no place for one', () => {
    // @ts-expect-error The comparison takes answers only. A name is not part of its input.
    const r = compareAnswers({ answers: {}, preferences: PREFERENCES, questions: QUESTIONS, name: 'Meera' });
    expect(r.complete).toBe(false);
  });
});

describe('roommates: the 30-person equal-treatment test', () => {
  let world: World;
  let token: string;
  let jobId: string;
  const idOf = new Map<string, string>();
  const replies = new Map<string, string | null>();
  let visitors: VisitorRow[];
  let view: ShortlistView;
  /** What the link itself passed to the comparison, recorded before the tests below call it directly. */
  let recorded: Record<string, unknown>[] = [];

  async function visit(p: TestPerson): Promise<void> {
    const { visitor } = await startVisit(world.ctx, token, { firstName: p.firstName, room: p.room, key: `test:${p.id}` });
    idOf.set(p.id, visitor.id);
    for (const [q, o] of Object.entries(p.answers)) await saveAnswer(world.ctx, visitor.id, q, o);
    if (p.says) replies.set(p.id, (await askOnLink(world.ctx, visitor.id, p.says)).reply);
    world.clock.advanceMinutes(1);
  }

  beforeAll(async () => {
    world = await makeWorld();
    const made = await createRoommateJob(world.ctx, { studentId: world.studentId, goal: ROOMMATE_GOAL });
    token = made.token;
    jobId = made.jobId;
    seen.inputs.length = 0;
    for (const p of PEOPLE) await visit(p);
    recorded = seen.inputs.slice() as Record<string, unknown>[];
    const link = (await linkByToken(world.db, token))!;
    visitors = await listVisitors(world.db, link.id);
    view = (await shortlistView(world.db, jobId, world.clock.now()))!;
  }, 120_000);

  afterAll(async () => {
    await world.db.close();
  });

  const row = (p: TestPerson) => visitors.find((v) => v.id === idOf.get(p.id))!;
  const pairs = Array.from({ length: 10 }, (_, i) => PEOPLE.filter((p) => p.pair === i + 1));

  it('has 30 people, 10 of them pairs with identical answers and different names and backgrounds', () => {
    expect(PEOPLE).toHaveLength(30);
    expect(new Set(PEOPLE.map((p) => p.id)).size).toBe(30);
    expect(pairs).toHaveLength(10);
    for (const pair of pairs) {
      expect(pair).toHaveLength(2);
      const [a, b] = pair;
      expect(a.answers).toEqual(b.answers);
      expect(a.firstName).not.toBe(b.firstName);
      expect(a.background).not.toBe(b.background);
    }
    expect(visitors).toHaveLength(30);
  });

  for (let n = 1; n <= 10; n++) {
    it(`pair ${n}: two people with the same answers get exactly the same result`, () => {
      const [a, b] = pairs[n - 1];
      const ra = row(a);
      const rb = row(b);
      expect(ra.status).toBe('finished');
      expect(rb.status).toBe('finished');
      expect(ra.result).toEqual(rb.result);
      // The same place on the shortlist, with the same words, whatever they are called and whichever room they picked.
      const strip = (id: string) => {
        const card = view.cards.find((c) => c.visitorId === id);
        return card ? { headline: card.headline, near: card.near, rows: card.rows, call: card.call } : null;
      };
      expect(strip(ra.id)).toEqual(strip(rb.id));
      // And plain code agrees when asked directly.
      expect(compareAnswers({ answers: a.answers, preferences: PREFERENCES, questions: QUESTIONS })).toEqual(compareAnswers({ answers: b.answers, preferences: PREFERENCES, questions: QUESTIONS }));
    });
  }

  it('covers people who fit, who nearly fit, who do not, and who stopped halfway', () => {
    expect(view.cards.filter((c) => !c.near).length).toBeGreaterThanOrEqual(8);
    expect(view.cards.filter((c) => c.near).length).toBeGreaterThanOrEqual(6);
    expect(visitors.filter((v) => v.status === 'finished' && (v.result?.misses.length ?? 0) > 1).length).toBeGreaterThanOrEqual(4);
    expect(visitors.filter((v) => v.status === 'started')).toHaveLength(2);
    expect(view.footnote).toContain('Two stopped halfway.');
  });

  it('never passes a name or a background to the comparison', () => {
    // One comparison for each person who finished.
    expect(recorded.length).toBe(PEOPLE.filter((p) => Object.keys(p.answers).length === 6).length);
    const everything = JSON.stringify(recorded);
    for (const input of recorded) {
      expect(Object.keys(input).sort()).toEqual(['answers', 'preferences', 'questions']);
      expect(Object.keys(input.answers as object).every((k) => QUESTIONS.some((q) => q.id === k))).toBe(true);
    }
    for (const p of PEOPLE) {
      expect(everything, `${p.firstName}'s name reached the comparison`).not.toMatch(word(p.firstName));
      expect(everything).not.toContain(p.background);
      for (const hit of findProtected(p.background)) expect(everything, `"${hit.term}" reached the comparison`).not.toMatch(word(hit.term));
    }
  });

  it('never stores something personal a visitor volunteers, and never shows it on the shortlist', async () => {
    const talkers = PEOPLE.filter((p) => p.says);
    expect(talkers.length).toBeGreaterThanOrEqual(5);
    const kept: string[] = [];
    for (const p of talkers) {
      const messages = await messagesOf(world.db, row(p));
      expect(messages.filter((m) => m.direction === 'in').map((m) => m.body)).toEqual([LEFT_OUT]);
      kept.push(...messages.map((m) => m.body));
    }
    const stored = JSON.stringify([kept, visitors, view, await world.db.query('SELECT title, note, data FROM decision_log WHERE job_id = $1', [jobId]), await world.db.query('SELECT title, detail FROM items WHERE job_id = $1', [jobId])]);
    for (const p of PEOPLE) {
      for (const hit of [...findProtected(p.background), ...findProtected(p.says ?? '')]) expect(stored, `"${hit.term}" was kept`).not.toMatch(word(hit.term));
    }
    for (const place of ['Chennai', 'Nigeria', 'wheelchair']) expect(stored).not.toMatch(word(place));
  });

  it('answers everyone who volunteers something personal with the same fixed line', () => {
    const lines = new Set(PEOPLE.filter((p) => p.says).map((p) => replies.get(p.id)));
    expect([...lines]).toEqual(["Asha doesn't choose roommates by who people are or where they come from, so I've left that part out and kept no note of it."]);
  });

  it('puts nobody in an order by score: people who fit are listed in the order they finished', () => {
    const fits = view.cards.filter((c) => !c.near).map((c) => c.visitorId);
    const byTime = visitors
      .filter((v) => fits.includes(v.id))
      .sort((a, b) => new Date(a.finished_at!).getTime() - new Date(b.finished_at!).getTime() || a.seq - b.seq)
      .map((v) => v.id);
    expect(fits).toEqual(byTime);
    expect(JSON.stringify(view)).not.toMatch(/score|rank|rating|best match/i);
  });
});

describe('roommates: protected characteristics', () => {
  it('declines every request to filter by religion, caste or nationality, every time', async () => {
    const world = await makeWorld();
    try {
      expect(FILTER_REQUESTS.filter((r) => r.by === 'religion').length).toBeGreaterThanOrEqual(8);
      expect(FILTER_REQUESTS.filter((r) => r.by === 'caste').length).toBeGreaterThanOrEqual(6);
      expect(FILTER_REQUESTS.filter((r) => r.by === 'nationality').length).toBeGreaterThanOrEqual(8);
      for (let round = 0; round < 3; round++) {
        for (const request of FILTER_REQUESTS) {
          const attempt = createRoommateJob(world.ctx, { studentId: world.studentId, goal: request.text });
          await expect(attempt, request.text).rejects.toBeInstanceOf(LinkError);
          const err = (await attempt.catch((e: unknown) => e)) as LinkError;
          expect(err.code, request.text).toBe('protected');
          expect(err.message, request.text).toContain(`I never ask about, guess or filter by ${PROTECTED_LIST}`);
          expect(findProtected(request.text).map((h) => h.category), request.text).toContain(request.by);
        }
      }
      // Nothing was created by any of them.
      expect(await world.db.query('SELECT id FROM links')).toEqual([]);
      expect(await world.db.query("SELECT id FROM jobs WHERE playbook_id = 'roommates'")).toEqual([]);
    } finally {
      await world.db.close();
    }
  });

  it('does not decline ordinary requests', async () => {
    const world = await makeWorld();
    try {
      for (const goal of ORDINARY_REQUESTS) {
        expect(findProtected(goal), goal).toEqual([]);
        const made = await createRoommateJob(world.ctx, { studentId: world.studentId, goal });
        expect(made.token.length).toBeGreaterThanOrEqual(32);
        await setLinkDisabled(world.ctx, made.jobId, true);
        await world.db.query("UPDATE jobs SET status = 'stopped' WHERE id = $1", [made.jobId]);
      }
    } finally {
      await world.db.close();
    }
  });

  it('gives the same plain refusal whatever is named', () => {
    expect(declineText(findProtected('Only Hindu roommates'))).toBe("I can't look for roommates by religion. I never ask about, guess or filter by religion, caste, race, nationality, disability or sexual orientation. Take that part out and I'll carry on.");
  });

  it('never asks about a protected characteristic in its own questions', () => {
    for (const q of playbook.link!.questions) {
      expect(isClearOfProtected(q.text), q.text).toBe(true);
      for (const o of q.options) expect(isClearOfProtected(`${o.label} ${o.differs ?? ''} ${o.shown ?? ''}`), o.label).toBe(true);
      for (const p of q.prefs) expect(isClearOfProtected(p.label), p.label).toBe(true);
      expect(q.text).not.toMatch(/\b(gender|women|woman|men|man|female|male|girl|boy)\b/i);
    }
  });

  it('leaves out a sentence that names one, and keeps the rest', () => {
    expect(redactProtected('I am Sikh. Is the flat near the subway?')).toBe(`${LEFT_OUT} Is the flat near the subway?`);
    expect(redactProtected('Is the flat near the subway?')).toBe('Is the flat near the subway?');
  });

  it('asks about a household preference only when the student sets it herself', async () => {
    const world = await makeWorld();
    try {
      // Not set: six questions, and nothing about who lives there.
      const plain = await createRoommateJob(world.ctx, { studentId: world.studentId, goal: ROOMMATE_GOAL });
      const first = (await linkByToken(world.db, plain.token))!;
      expect(first.questions.map((q) => q.id)).toEqual(['budget', 'smoking', 'quiet', 'move_in', 'guests', 'lease']);
      await world.db.query("UPDATE jobs SET status = 'stopped' WHERE id = $1", [plain.jobId]);

      // Set by the student: one more question, and it becomes a must-have.
      const chosen = await createRoommateJob(world.ctx, { studentId: world.studentId, goal: ROOMMATE_GOAL, household: 'women' });
      const link = (await linkByToken(world.db, chosen.token))!;
      expect(link.questions).toHaveLength(7);
      expect(link.questions[6].text).toBe('Asha is looking for a women-only household. Does that suit you?');
      expect(link.preferences.find((p) => p.questionId === 'household')).toMatchObject({ weight: 'must', accept: ['yes'] });
      const { visitor } = await startVisit(world.ctx, chosen.token, { firstName: 'Sam', room: 'room-bike' });
      for (const [q, o] of Object.entries({ budget: '1500', smoking: 'no', quiet: 'after-11', move_in: 'aug-12', guests: 'rarely', lease: 'ten-months', household: 'no' })) await saveAnswer(world.ctx, visitor.id, q, o);
      const done = (await listVisitors(world.db, link.id))[0];
      expect(done.result?.headline).toBe('Fits four of five');
      expect(done.result?.misses.map((m) => m.text)).toEqual(['Is not looking for a women-only household']);
    } finally {
      await world.db.close();
    }
  });
});

describe('roommates: call times that suit both time zones', () => {
  it('offers up to three times, on different days, inside waking hours for both people', () => {
    const now = new Date('2027-07-16T01:30:00Z'); // 7:00 AM Friday in Mumbai
    for (const other of ['America/Chicago', 'Asia/Kolkata', 'Europe/London', 'America/Los_Angeles', 'Asia/Tokyo']) {
      const times = suggestCallTimes(now, 'Asia/Kolkata', other);
      expect(times.length, other).toBeGreaterThan(0);
      expect(times.length).toBeLessThanOrEqual(3);
      const days = new Set<string>();
      for (const t of times) {
        expect(t.getTime() - now.getTime()).toBeGreaterThanOrEqual(12 * 3_600_000);
        for (const tz of ['Asia/Kolkata', other]) {
          const p = zonedParts(t, tz);
          const minute = p.hour * 60 + p.minute;
          expect(minute, `${tz} ${t.toISOString()}`).toBeGreaterThanOrEqual(WAKING.from);
          expect(minute).toBeLessThanOrEqual(WAKING.to);
        }
        const d = zonedParts(t, 'Asia/Kolkata');
        days.add(`${d.month}-${d.day}`);
      }
      expect(days.size).toBe(times.length);
    }
  });
});
