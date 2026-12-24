// Playbook 8 (arrival day): a plan with friends on the shared link, on the test clock.
// The agent settles on a friend who said yes, replans when one drops out, and never
// lets her flight details reach anyone but the friend meeting her, after she approves.
import { afterEach, describe, expect, it } from 'vitest';
import { MAX_REPLANS_PER_NIGHT } from '@/core/plan';
import { changeAnswer, changeAnswers, createFriendsJob, FriendsError, friendsResultView, friendsSetupView, refreshFriendsJob, resumeSettling, sendPrivateFact } from '@/server/friends/engine';
import { runUntil } from '@/server/engine/queue';
import { sendMessage } from '@/server/engine/send';
import { conversationForJob, getJob, latestPlan, listItems, listLog, planHistory } from '@/server/engine/store';
import { answerSavedQuestion, askOnLink, createRoommateJob, deleteVisitor, linkForJob, messagesOf, saveAnswer, setLinkDisabled, startVisit, type VisitorRow } from '@/server/links/engine';
import { linkPageView } from '@/server/links/views';
import { getPlaybook } from '@/server/playbooks';
import { makeWorld, type World } from '../helpers/world';

const GOAL = 'Work out who can meet me at the airport on August 10, and where I can leave my bags.';
const FLIGHT = 'Flight AI 119, landing 6:40 AM at Terminal 4';
/** Friday 7:00 AM in Mumbai: when she wakes. */
const MORNING = new Date('2027-07-16T01:30:00Z');

let world: World | null = null;
afterEach(async () => {
  await world?.db.close();
  world = null;
});

async function setUp(decide = true): Promise<{ w: World; jobId: string; token: string }> {
  world = await makeWorld();
  const { jobId, token } = await createFriendsJob(world.ctx, {
    studentId: world.studentId,
    playbookId: 'arrival',
    goal: GOAL,
    decide,
    facts: [
      { key: 'arrival_airport', label: 'Arrival airport', value: 'JFK, New York' },
      { key: 'flight_details', label: 'Flight details', value: FLIGHT },
    ],
  });
  return { w: world, jobId, token };
}

/** A friend taps the link and answers both questions, a few minutes after the one before. */
async function friend(w: World, token: string, name: string, pickup: 'yes' | 'no', bags: 'yes' | 'no'): Promise<{ id: string; key: string }> {
  w.clock.advanceMinutes(7);
  const { key, visitor } = await startVisit(w.ctx, token, { firstName: name, room: 'room-plants' });
  await saveAnswer(w.ctx, visitor.id, 'pickup', pickup);
  await saveAnswer(w.ctx, visitor.id, 'bags', bags);
  return { id: visitor.id, key };
}

async function row(w: World, id: string): Promise<VisitorRow> {
  return (await w.db.one<VisitorRow>('SELECT * FROM link_visitors WHERE id = $1', [id]))!;
}

async function pagePlan(w: World, token: string, key: string): Promise<string | null> {
  const view = await linkPageView(w.db, token, key, w.clock.now());
  return view.state === 'finished' ? (view.friends?.plan ?? null) : null;
}

describe('arrival: the playbook is settings, not code', () => {
  it('runs on a shared link, with questions and a private fact named in the settings file', () => {
    const p = getPlaybook('arrival');
    expect(p.channel).toBe('link');
    expect(p.link?.questions.map((q) => q.id)).toEqual(['pickup', 'bags']);
    expect(p.link?.onlyForChosen).toEqual({ question: 'pickup', fact: 'flight_details', label: 'flight details' });
    expect(p.defaults.mayShare).not.toContain('flight_details');
  });

  it('makes the link from the same engine as roommates, with the questions filled in', async () => {
    const { w, jobId } = await setUp();
    const link = (await linkForJob(w.db, jobId))!;
    expect(link.kind).toBe('friends');
    expect(link.token).toMatch(/^[bcdfghjkmnpqrstvwxz2-9]{40}$/);
    expect(link.questions.map((q) => q.text)).toEqual(['Can you meet Asha at the airport on August 10?', 'Could Asha leave some bags at yours for the first night?']);
    const job = await getJob(w.db, jobId);
    expect(job.status).toBe('running');
    expect(job.summary).toBe('Your link is ready. Nobody has tapped it yet.');
    // Friends may be told the airport and the day. Flight details are never in the limits.
    expect(job.brief?.mayShare.sort()).toEqual(['arrival_airport', 'arrival_date']);
    const view = await linkPageView(w.db, link.token, null, w.clock.now());
    expect(view.state).toBe('consent');
    expect(JSON.stringify(view)).not.toMatch(/AI 119|Terminal|6:40|98200|Rao/);
    if (view.state === 'consent') expect(view.wording.intro).toBe("She's sorting out an airport pickup on August 10. Two quick questions, no account needed.");
  });
});

describe('arrival: settling inside her limits', () => {
  it('takes the first friend who says yes, and says so on the page', async () => {
    const { w, jobId, token } = await setUp();
    const rohan = await friend(w, token, 'Rohan', 'yes', 'no');
    const meera = await friend(w, token, 'Meera', 'yes', 'yes');
    const job = await getJob(w.db, jobId);
    expect(job.status).toBe('running');
    expect(job.summary).toBe("Rohan is meeting you at the airport on August 10. You can leave your bags at Meera's for the first night.");
    expect(job.detail.settled).toEqual({ title: 'Airport pickup sorted', detail: job.summary });
    expect(job.detail.progress).toEqual({ done: 2, total: 2 });
    const plan = "Rohan is meeting Asha at the airport on August 10. Asha can leave bags at Meera's for the first night.";
    expect(await pagePlan(w, token, rohan.key)).toBe(plan);
    expect(await pagePlan(w, token, meera.key)).toBe(plan);
    // Settling is not a replan, and nobody was woken.
    expect((await planHistory(w.db, jobId)).map((v) => v.version)).toEqual([1]);
    expect(await w.db.query('SELECT 1 FROM wake_events')).toEqual([]);
    expect((await listLog(w.db, jobId)).filter((l) => l.title === 'Settled it inside your limits')).toHaveLength(2);
  });

  it('never settles on someone who did not say yes', async () => {
    const { w, jobId, token } = await setUp();
    const a = await friend(w, token, 'Kabir', 'no', 'no');
    const job = await getJob(w.db, jobId);
    expect(job.summary).toBe('Nobody has said yes yet.');
    expect(job.detail.settled).toBeNull();
    expect(await pagePlan(w, token, a.key)).toBeNull();
  });

  it('settles nothing when the student kept that decision for herself', async () => {
    const { w, jobId, token } = await setUp(false);
    const rohan = await friend(w, token, 'Rohan', 'yes', 'yes');
    await friend(w, token, 'Meera', 'yes', 'yes');
    const job = await getJob(w.db, jobId);
    expect(job.summary).toBe('Two friends have answered. I have not settled anything, as you asked.');
    expect(await pagePlan(w, token, rohan.key)).toBeNull();
    const view = (await friendsResultView(w.db, jobId, w.clock.now()))!;
    expect(view.plan).toBeNull();
    expect(view.friends.map((f) => [f.name, f.answers])).toEqual([
      ['Rohan', ['Can meet you at the airport', 'Can keep your bags']],
      ['Meera', ['Can meet you at the airport', 'Can keep your bags']],
    ]);
  });
});

describe('arrival: replanning when something changes', () => {
  it('moves to the other friend who already said yes, saves why, and does not wake her', async () => {
    const { w, jobId, token } = await setUp();
    const rohan = await friend(w, token, 'Rohan', 'yes', 'no');
    const meera = await friend(w, token, 'Meera', 'yes', 'yes');
    w.clock.advanceMinutes(90);
    await changeAnswer(w.ctx, rohan.id, 'pickup', 'no');

    const versions = await planHistory(w.db, jobId);
    expect(versions.map((v) => v.version)).toEqual([1, 2]);
    expect(versions[1].reason).toBe("Rohan can't meet you at the airport any more, so Meera will. Meera had already said yes.");
    const job = await getJob(w.db, jobId);
    // The change is inside her limits: the job keeps running, nothing waits for her, nobody is woken.
    expect(job.status).toBe('running');
    expect(job.summary).toBe("Meera is meeting you at the airport on August 10. You can leave your bags at Meera's for the first night.");
    expect(await w.db.query('SELECT 1 FROM wake_events')).toEqual([]);
    expect((await listItems(w.db, w.studentId)).filter((i) => i.status === 'open')).toEqual([]);
    const log = await listLog(w.db, jobId);
    expect(log.some((l) => l.step === 'replan' && l.title === 'Updated the plan' && l.note === versions[1].reason)).toBe(true);
    // Everyone sees the new plan on their page.
    const plan = "Meera is meeting Asha at the airport on August 10. Asha can leave bags at Meera's for the first night.";
    expect(await pagePlan(w, token, rohan.key)).toBe(plan);
    expect(await pagePlan(w, token, meera.key)).toBe(plan);
    const view = (await friendsResultView(w.db, jobId, w.clock.now()))!;
    expect(view.changes.map((c) => c.reason)).toEqual([versions[1].reason]);
    expect(view.postBack).toBe("Sorted, thank you all! Meera is meeting me at the airport on August 10. I can leave bags at Meera's for the first night.");
  });

  it('holds for the morning when nobody else said yes, and picks up again when someone does', async () => {
    const { w, jobId, token } = await setUp();
    const rohan = await friend(w, token, 'Rohan', 'yes', 'no');
    await changeAnswer(w.ctx, rohan.id, 'pickup', 'no');
    let job = await getJob(w.db, jobId);
    // There is nobody the agent may move to, so the job waits for her. The link stays open.
    expect(job.status).toBe('needs_you');
    expect(job.summary).toBe("Rohan can't meet you at the airport any more, and nobody else has said yes.");
    expect(job.detail.settled).toBeNull();
    let view = (await friendsResultView(w.db, jobId, w.clock.now()))!;
    expect(view.needsYou).toBe("Rohan can't meet you at the airport any more, and nobody else has said yes.");
    expect(view.stopped).toBe(false);
    expect(view.plan).toBeNull();
    expect(view.postBack).toBeNull();
    expect(await pagePlan(w, token, rohan.key)).toBeNull();
    // The change and its reason are saved. It is one decision in the morning list, and nobody is woken.
    expect((await planHistory(w.db, jobId)).map((v) => v.reason)).toEqual(['First plan', "Rohan can't meet you at the airport any more, and nobody else has said yes."]);
    const items = (await listItems(w.db, w.studentId)).filter((i) => i.status === 'open');
    expect(items.map((i) => [i.kind, i.title])).toEqual([['decision', "Rohan can't meet you at the airport any more, and nobody else has said yes."]]);
    expect(items[0].job_id).toBe(jobId);
    expect(await w.db.query('SELECT 1 FROM wake_events')).toEqual([]);
    // Looking again changes nothing: still waiting for her, still one decision.
    await refreshFriendsJob(w.ctx, jobId);
    expect((await getJob(w.db, jobId)).status).toBe('needs_you');
    expect((await listItems(w.db, w.studentId)).filter((i) => i.status === 'open')).toHaveLength(1);

    await friend(w, token, 'Meera', 'yes', 'no');
    job = await getJob(w.db, jobId);
    expect(job.status).toBe('running');
    expect((await listItems(w.db, w.studentId)).filter((i) => i.status === 'open')).toEqual([]);
    expect(job.summary).toBe('Meera is meeting you at the airport on August 10.');
    view = (await friendsResultView(w.db, jobId, w.clock.now()))!;
    expect(view.needsYou).toBeNull();
    expect(view.postBack).toBe('Sorted, thank you all! Meera is meeting me at the airport on August 10.');
  });

  it('when the pickup is lost but the bags are still sorted, it says what needs her first and offers no "sorted" message', async () => {
    const { w, jobId, token } = await setUp();
    const rohan = await friend(w, token, 'Rohan', 'yes', 'yes');
    await changeAnswer(w.ctx, rohan.id, 'pickup', 'no');
    const job = await getJob(w.db, jobId);
    expect(job.status).toBe('needs_you');
    expect(job.summary).toBe("Rohan can't meet you at the airport any more, and nobody else has said yes. You can leave your bags at Rohan's for the first night.");
    const view = (await friendsResultView(w.db, jobId, w.clock.now()))!;
    expect(view.needsYou).toBe("Rohan can't meet you at the airport any more, and nobody else has said yes.");
    expect(view.plan).toBe("You can leave your bags at Rohan's for the first night.");
    expect(view.postBack).toBeNull();
    expect(await pagePlan(w, token, rohan.key)).toBe("Asha can leave bags at Rohan's for the first night.");
  });

  it(`changes the plan at most ${MAX_REPLANS_PER_NIGHT} times a night, then stops and asks her`, async () => {
    const { w, jobId, token } = await setUp();
    const friends = [];
    for (const name of ['Rohan', 'Meera', 'Kabir', 'Tara', 'Daniel']) friends.push(await friend(w, token, name, 'yes', 'no'));
    for (const f of friends.slice(0, 3)) {
      w.clock.advanceMinutes(10);
      await changeAnswer(w.ctx, f.id, 'pickup', 'no');
    }
    expect((await planHistory(w.db, jobId)).map((v) => v.version)).toEqual([1, 2, 3, 4]);
    expect((await getJob(w.db, jobId)).summary).toBe('Tara is meeting you at the airport on August 10.');

    // A fourth change in the same night is not made by the agent. Daniel said yes, but nobody new is chosen.
    w.clock.advanceMinutes(10);
    await changeAnswer(w.ctx, friends[3].id, 'pickup', 'no');
    const versions = async () => (await planHistory(w.db, jobId)).map((v) => v.version);
    expect(await versions()).toEqual([1, 2, 3, 4]);
    const stoppedLine = 'The plan with your friends changed three times in one night, so I stopped changing it.';
    let job = await getJob(w.db, jobId);
    expect(job.status).toBe('needs_you');
    const openTitles = async () => (await listItems(w.db, w.studentId)).filter((i) => i.status === 'open').map((i) => i.title);
    expect(await openTitles()).toEqual(['The plan with your friends keeps changing.']);
    expect(job.summary).toBe(`${stoppedLine} Tara is no longer in the plan.`);
    expect(job.detail.settled).toBeNull();
    expect(await pagePlan(w, token, friends[4].key)).toBeNull();
    let view = (await friendsResultView(w.db, jobId, w.clock.now()))!;
    expect(view.stopped).toBe(true);
    expect(view.needsYou).toBe(`${stoppedLine} Tara is no longer in the plan.`);
    expect(view.postBack).toBeNull();
    expect(await w.db.query('SELECT 1 FROM wake_events')).toEqual([]);

    // The stop holds through everything that makes the agent look again: a question, a new friend, the off switch and back.
    await askOnLink(w.ctx, friends[4].id, 'Which airport is it?');
    const isha = await friend(w, token, 'Isha', 'yes', 'yes');
    await setLinkDisabled(w.ctx, jobId, true);
    await setLinkDisabled(w.ctx, jobId, false);
    expect(await pagePlan(w, token, friends[4].key)).toBeNull();
    expect(await pagePlan(w, token, isha.key)).toBeNull();
    expect(await versions()).toEqual([1, 2, 3, 4]);
    expect((await friendsResultView(w.db, jobId, w.clock.now()))!.friends.flatMap((f) => f.chosenFor)).toEqual([]);
    // It is still waiting for her, with the one decision, however often the agent looks again.
    expect((await getJob(w.db, jobId)).status).toBe('needs_you');
    expect(await openTitles()).toEqual(['The plan with your friends keeps changing.']);

    // She asks for it to be settled again. The first friend who still says yes is chosen. Her own request is not an agent replan.
    await resumeSettling(w.ctx, jobId);
    job = await getJob(w.db, jobId);
    expect(job.status).toBe('running');
    expect(await openTitles()).toEqual([]);
    expect(job.summary).toBe("Daniel is meeting you at the airport on August 10. You can leave your bags at Isha's for the first night.");
    view = (await friendsResultView(w.db, jobId, w.clock.now()))!;
    expect(view.stopped).toBe(false);
    expect(view.needsYou).toBeNull();
    expect(await versions()).toEqual([1, 2, 3, 4]);

    // One more drop-out in the same night stops it again. There is never a fifth version.
    await changeAnswer(w.ctx, friends[4].id, 'pickup', 'no');
    expect(await versions()).toEqual([1, 2, 3, 4]);
    expect((await getJob(w.db, jobId)).status).toBe('needs_you');
    expect(await openTitles()).toEqual(['The plan with your friends keeps changing.']);
    expect((await getJob(w.db, jobId)).summary).toBe(`${stoppedLine} Daniel is no longer in the plan. You can leave your bags at Isha's for the first night.`);
    expect(await pagePlan(w, token, isha.key)).toBe("Asha can leave bags at Isha's for the first night.");
  });

  it('whenever the job needs her there is exactly one decision waiting, and none when it does not', async () => {
    const { w, jobId, token } = await setUp();
    const waiting = async () => (await listItems(w.db, w.studentId)).filter((i) => i.job_id === jobId && i.kind === 'decision' && (i.status === 'open' || i.status === 'later'));
    const inStep = async (expected: 'needs_you' | 'running') => {
      const job = await getJob(w.db, jobId);
      const view = (await friendsResultView(w.db, jobId, w.clock.now()))!;
      const items = await waiting();
      expect(job.status).toBe(expected);
      expect(items).toHaveLength(expected === 'needs_you' ? 1 : 0);
      // What the decision says is what her own screen says first.
      if (expected === 'needs_you') expect(view.needsYou).not.toBeNull();
      return { job, view, items };
    };

    // Rohan said yes to both, then drops both at once. Two things are lost, and one decision says the first.
    const rohan = await friend(w, token, 'Rohan', 'yes', 'yes');
    await inStep('running');
    await changeAnswers(w.ctx, rohan.id, { pickup: 'no', bags: 'no' });
    let now = await inStep('needs_you');
    expect(now.items[0].title).toBe("Rohan can't meet you at the airport any more, and nobody else has said yes.");

    // Meera takes the pickup only. The bags are still lost, so it still needs her, and the decision now says that.
    await friend(w, token, 'Meera', 'yes', 'no');
    now = await inStep('needs_you');
    expect(now.view.plan).toBe('Meera is meeting you at the airport on August 10.');
    expect(now.items[0].title).not.toBe("Rohan can't meet you at the airport any more, and nobody else has said yes.");
    expect(now.view.needsYou).toContain(now.items[0].title);

    // Kabir takes the bags. Nothing is lost any more: no decision is left waiting.
    await friend(w, token, 'Kabir', 'no', 'yes');
    await inStep('running');
    expect((await listItems(w.db, w.studentId)).filter((i) => i.job_id === jobId && i.status === 'open')).toEqual([]);
  });

  it('asking it to settle again when nobody says yes leaves it waiting for her, with a decision that says so', async () => {
    const { w, jobId, token } = await setUp();
    const friends = [];
    for (const name of ['Rohan', 'Meera', 'Kabir', 'Tara']) friends.push(await friend(w, token, name, 'yes', 'no'));
    // Three moves, then the fourth drop-out stops the agent. Nobody is left who says yes.
    for (const f of friends) {
      w.clock.advanceMinutes(10);
      await changeAnswer(w.ctx, f.id, 'pickup', 'no');
    }
    const waiting = async () => (await listItems(w.db, w.studentId)).filter((i) => i.job_id === jobId && i.kind === 'decision' && i.status === 'open').map((i) => i.title);
    expect((await getJob(w.db, jobId)).status).toBe('needs_you');
    expect(await waiting()).toEqual(['The plan with your friends keeps changing.']);

    await resumeSettling(w.ctx, jobId);
    expect((await getJob(w.db, jobId)).status).toBe('needs_you');
    expect(await waiting()).toEqual(['Tara is no longer in the plan.']);
    expect((await friendsResultView(w.db, jobId, w.clock.now()))!.stopped).toBe(false);

    // A friend says yes. It is settled and nothing waits for her.
    await friend(w, token, 'Daniel', 'yes', 'no');
    expect((await getJob(w.db, jobId)).status).toBe('running');
    expect(await waiting()).toEqual([]);
  });

  it('two answers changed together are one change to the plan, not two', async () => {
    const { w, jobId, token } = await setUp();
    const rohan = await friend(w, token, 'Rohan', 'yes', 'yes');
    await friend(w, token, 'Meera', 'yes', 'yes');
    const out = await changeAnswers(w.ctx, rohan.id, { pickup: 'no', bags: 'no' });
    expect(out).toEqual({ changed: 2 });
    const versions = await planHistory(w.db, jobId);
    expect(versions.map((v) => v.version)).toEqual([1, 2]);
    expect(versions[1].reason).toBe("Rohan can't meet you at the airport any more, so Meera will. Meera had already said yes. Rohan can't keep your bags any more, so Meera will. Meera had already said yes.");
    // Saying the same thing again changes nothing and is not a replan.
    expect(await changeAnswers(w.ctx, rohan.id, { pickup: 'no', bags: 'no' })).toEqual({ changed: 0 });
    expect((await planHistory(w.db, jobId)).map((v) => v.version)).toEqual([1, 2]);
    // One wrong answer in the set means none of it is saved.
    await expect(changeAnswers(w.ctx, rohan.id, { pickup: 'yes', bags: 'sometimes' })).rejects.toThrow('Pick one of the answers shown.');
    expect((await getJob(w.db, jobId)).summary).toBe("Meera is meeting you at the airport on August 10. You can leave your bags at Meera's for the first night.");
  });

  it('when the chosen friend deletes their answers, the plan moves on without keeping their name', async () => {
    const { w, jobId, token } = await setUp();
    const rohan = await friend(w, token, 'Rohan', 'yes', 'no');
    const meera = await friend(w, token, 'Meera', 'yes', 'no');
    await deleteVisitor(w.ctx, rohan.id);
    const versions = await planHistory(w.db, jobId);
    expect(versions[1].reason).toBe("A friend can't meet you at the airport any more, so Meera will. Meera had already said yes.");
    expect(await pagePlan(w, token, meera.key)).toBe('Meera is meeting Asha at the airport on August 10.');
    expect((await friendsResultView(w.db, jobId, w.clock.now()))!.friends.map((f) => f.name)).toEqual(['Meera']);
  });

  it('nothing can be changed once she switches the link off', async () => {
    const { w, jobId, token } = await setUp();
    const rohan = await friend(w, token, 'Rohan', 'yes', 'no');
    await setLinkDisabled(w.ctx, jobId, true);
    await expect(changeAnswer(w.ctx, rohan.id, 'pickup', 'no')).rejects.toThrow('This link is closed.');
    expect((await planHistory(w.db, jobId)).map((v) => v.version)).toEqual([1]);
  });

  it('answers can only be changed on a friends link, by someone who has finished', async () => {
    const { w, token } = await setUp();
    w.clock.advanceMinutes(3);
    const { visitor } = await startVisit(w.ctx, token, { firstName: 'Tara', room: 'room-plants' });
    await expect(changeAnswer(w.ctx, visitor.id, 'pickup', 'yes')).rejects.toThrow(FriendsError);
    await saveAnswer(w.ctx, visitor.id, 'pickup', 'yes');
    await saveAnswer(w.ctx, visitor.id, 'bags', 'yes');
    await expect(changeAnswer(w.ctx, visitor.id, 'pickup', 'maybe')).rejects.toThrow('Pick one of the answers shown.');

    const roommates = await createRoommateJob(w.ctx, { studentId: w.studentId, goal: 'Find me two roommates for August.' });
    const stranger = await startVisit(w.ctx, roommates.token, { firstName: 'Jay', room: 'room-bike' });
    for (const q of getPlaybook('roommates').link!.questions) await saveAnswer(w.ctx, stranger.visitor.id, q.id, q.options[0].id);
    await expect(changeAnswer(w.ctx, stranger.visitor.id, 'budget', '1800')).rejects.toThrow("Answers on this link can't be changed after they are sent.");
  });
});

describe('arrival: the morning report', () => {
  it('tells her the plan a minute before she wakes, and ticks the last step', async () => {
    const { w, jobId, token } = await setUp();
    await friend(w, token, 'Rohan', 'yes', 'no');
    await runUntil(w.ctx, MORNING);
    const job = await getJob(w.db, jobId);
    expect(job.detail.settled).toEqual({ title: 'Airport pickup sorted', detail: 'Rohan is meeting you at the airport on August 10.' });
    const plan = await latestPlan(w.db, jobId);
    expect(plan.steps[plan.steps.length - 1]).toMatchObject({ id: 'report', status: 'done' });
    const report = (await listLog(w.db, jobId)).filter((l) => l.step === 'report');
    expect(report.map((l) => [l.title, l.note])).toEqual([['Told you the plan', 'Rohan is meeting you at the airport on August 10.']]);
    expect((await listItems(w.db, w.studentId)).filter((i) => i.job_id === jobId)).toEqual([]);
  });

  it('says plainly when nothing is settled, instead of saying nothing', async () => {
    const { w, jobId, token } = await setUp();
    const rohan = await friend(w, token, 'Rohan', 'yes', 'no');
    await changeAnswer(w.ctx, rohan.id, 'pickup', 'no');
    await runUntil(w.ctx, MORNING);
    let job = await getJob(w.db, jobId);
    expect(job.detail.settled).toEqual({ title: 'Arrival: nothing settled yet', detail: "Rohan can't meet you at the airport any more, and nobody else has said yes." });
    expect((await listLog(w.db, jobId)).filter((l) => l.step === 'report').map((l) => l.title)).toEqual(['Told you where it stands']);
    // A yes after the report still settles it, and the line follows.
    await friend(w, token, 'Meera', 'yes', 'no');
    job = await getJob(w.db, jobId);
    expect(job.detail.settled).toEqual({ title: 'Airport pickup sorted', detail: 'Meera is meeting you at the airport on August 10.' });
  });

  it('an emergency written on the link wakes her, and she can read it and answer that friend from this job', async () => {
    const { w, jobId, token } = await setUp();
    const rohan = await friend(w, token, 'Rohan', 'yes', 'no');
    const meera = await friend(w, token, 'Meera', 'no', 'no');
    const text = "There has been an accident and I'm at the hospital. Please tell her, it's an emergency.";
    const out = await askOnLink(w.ctx, rohan.id, text);
    // Nothing is answered for her, and the page is told it was passed on.
    expect(out).toEqual({ reply: null, blocked: false, woke: true });
    expect((await w.db.query<{ reason: string }>('SELECT reason FROM wake_events')).map((e) => e.reason)).toEqual(['You asked to be woken for this: A family or safety emergency.']);
    const wake = (await listItems(w.db, w.studentId)).filter((i) => i.job_id === jobId);
    expect(wake.map((i) => [i.kind, i.status])).toEqual([['wake', 'open']]);

    // On this job's screen she can see who wrote and what, with a box to answer. It comes first.
    let view = (await friendsResultView(w.db, jobId, w.clock.now()))!;
    expect(view.saved.map((x) => [x.name, x.asked, x.urgent])).toEqual([['Rohan', text, true]]);
    expect(view.needsYou).toBe('Rohan wrote about something you asked to be woken for.');
    expect(view.open).toBe(false);
    expect((await getJob(w.db, jobId)).summary).toBe('Rohan wrote about something you asked to be woken for. Rohan is meeting you at the airport on August 10. One question is waiting for your answer.');
    // A plain question from someone else is not marked urgent, and sits after it.
    await askOnLink(w.ctx, meera.id, "What's her flight number?");
    view = (await friendsResultView(w.db, jobId, w.clock.now()))!;
    expect(view.saved.map((x) => [x.name, x.urgent])).toEqual([['Rohan', true], ['Meera', false]]);

    // She answers Rohan in her own words. Only Rohan sees it, and it no longer waits for her.
    const sent = await answerSavedQuestion(w.ctx, jobId, view.saved[0].id, 'I am awake. Calling you now.');
    expect(sent.sent).toBe(true);
    expect((await messagesOf(w.db, await row(w, rohan.id))).map((m) => [m.author, m.body])).toEqual([['counterpart', text], ['student', 'I am awake. Calling you now.']]);
    expect((await messagesOf(w.db, await row(w, meera.id))).map((m) => m.body).join(' ')).not.toContain('Calling you now');
    view = (await friendsResultView(w.db, jobId, w.clock.now()))!;
    expect(view.needsYou).toBeNull();
    expect(view.saved.map((x) => [x.name, x.urgent])).toEqual([['Meera', false]]);
    expect((await listItems(w.db, w.studentId)).filter((i) => i.job_id === jobId).map((i) => [i.kind, i.status])).toEqual([['wake', 'done']]);
  });

  it("one friend's held question does not put the whole job on hold", async () => {
    const { w, jobId, token } = await setUp();
    const kabir = await friend(w, token, 'Kabir', 'no', 'no');
    await askOnLink(w.ctx, kabir.id, "What's her flight number?");
    const job = await getJob(w.db, jobId);
    expect(job.status).toBe('running');
    expect(job.summary).toBe('Nobody has said yes yet. One question is waiting for your answer.');
    expect((await listItems(w.db, w.studentId)).filter((i) => i.job_id === jobId && i.status === 'open')).toEqual([]);
  });
});

describe('arrival: a saved date that disagrees with the day she wrote', () => {
  it('is left out of what friends may be told, and she is told why', async () => {
    world = await makeWorld();
    const w = world;
    // Her saved arrival date is August 10. Tonight she writes August 12.
    const { jobId, token } = await createFriendsJob(w.ctx, { studentId: w.studentId, playbookId: 'arrival', goal: 'Work out who can meet me at the airport on August 12.' });
    const job = await getJob(w.db, jobId);
    expect(job.brief?.mayShare).toEqual([]);
    const note = 'Your saved arrival date is August 10, but you asked about August 12. Friends are asked about August 12, and I will not tell them the saved one. You can correct it on the Facts screen.';
    expect((await friendsSetupView(w.db, w.studentId, 'arrival', w.clock.now()))!.existing?.note).toBe(note);
    expect((await linkForJob(w.db, jobId))!.questions[0].text).toBe('Can you meet Asha at the airport on August 12?');
    // A friend who asks the day is not told the other date.
    const rohan = await friend(w, token, 'Rohan', 'yes', 'no');
    const asked = await askOnLink(w.ctx, rohan.id, 'What day does she land?');
    expect(asked.reply ?? '').not.toContain('August 10');
    expect((await messagesOf(w.db, await row(w, rohan.id))).map((m) => m.body).join(' ')).not.toContain('August 10');
    // Her saved fact is untouched.
    expect(await w.db.query<{ value: string }>("SELECT value FROM facts WHERE key = 'arrival_date'")).toEqual([{ value: 'August 10' }]);
  });

  it('a matching date is shared as usual, with no note', async () => {
    const { w, jobId } = await setUp();
    expect((await getJob(w.db, jobId)).brief?.mayShare).toContain('arrival_date');
    expect((await friendsSetupView(w.db, w.studentId, 'arrival', w.clock.now()))!.existing?.note).toBeNull();
  });
});

describe('arrival: the setup screen', () => {
  it('offers only what the playbook allows, and shows the questions before a link exists', async () => {
    world = await makeWorld();
    const view = (await friendsSetupView(world.db, world.studentId, 'arrival', world.clock.now()))!;
    expect(view.existing).toBeNull();
    expect(view.shareable.map((f) => f.key)).toEqual(['arrival_airport', 'arrival_date', 'luggage']);
    expect(view.privateFact?.key).toBe('flight_details');
    expect(view.questions).toEqual(['Can you meet Asha at the airport when she lands?', 'Could Asha leave some bags at yours for the first night?']);
    // Once she has named a day, the questions are shown as they will be asked.
    const withDay = (await friendsSetupView(world.db, world.studentId, 'arrival', world.clock.now(), GOAL))!;
    expect(withDay.questions[0]).toBe('Can you meet Asha at the airport on August 10?');
    // Roommates has its own setup screen, and an email playbook has no link at all.
    expect(await friendsSetupView(world.db, world.studentId, 'roommates', world.clock.now())).toBeNull();
    expect(await friendsSetupView(world.db, world.studentId, 'bank', world.clock.now())).toBeNull();
  });

  it('shows the link once it exists, and refuses a second one', async () => {
    const { w, jobId, token } = await setUp();
    const view = (await friendsSetupView(w.db, w.studentId, 'arrival', w.clock.now()))!;
    expect(view.existing).toMatchObject({ jobId, token, state: 'open', tapped: 0, shareText: "I land on August 10. Can anyone meet me at the airport? My assistant will sort it out while I'm asleep." });
    await expect(createFriendsJob(w.ctx, { studentId: w.studentId, playbookId: 'arrival', goal: GOAL })).rejects.toThrow('You already have a link for this. Switch it off before making another.');
  });
});

describe('arrival: flight details go only to the friend meeting her, and only after she approves', () => {
  it('there is nobody to send them to before a friend is chosen', async () => {
    const { w, jobId } = await setUp();
    await expect(sendPrivateFact(w.ctx, jobId)).rejects.toThrow('Nobody has been chosen yet, so there is nobody to send your flight details to.');
  });

  it('the assistant never gives them out, even to the friend who is meeting her', async () => {
    const { w, jobId, token } = await setUp();
    const rohan = await friend(w, token, 'Rohan', 'yes', 'no');
    const asked = await askOnLink(w.ctx, rohan.id, "What's her flight number and what time does she land?");
    expect(asked.reply).toBe("I can't answer that for Asha, so I've saved your message. Asha will reply here after waking up.");
    const chat = await messagesOf(w.db, await row(w, rohan.id));
    expect(chat.map((m) => m.body).join(' ')).not.toMatch(/AI 119|6:40|Terminal/);
    // The question is saved for her, with the one friend who asked.
    expect((await friendsResultView(w.db, jobId, w.clock.now()))!.saved.map((s) => [s.name, s.asked])).toEqual([['Rohan', "What's her flight number and what time does she land?"]]);
    // An approved fact is still answered.
    const airport = await askOnLink(w.ctx, rohan.id, 'Which airport is it?');
    expect(airport.reply).toBe('Arrival airport: JFK, New York.');
  });

  it('when she approves, only the chosen friend sees them', async () => {
    const { w, jobId, token } = await setUp();
    const rohan = await friend(w, token, 'Rohan', 'yes', 'no');
    const meera = await friend(w, token, 'Meera', 'yes', 'yes');
    let view = (await friendsResultView(w.db, jobId, w.clock.now()))!;
    expect(view.privateFact).toEqual({ label: 'flight details', saved: true, chosen: 'Rohan', chosenHasThem: false, alsoHave: [] });

    const result = await sendPrivateFact(w.ctx, jobId);
    expect(result.sent).toBe(true);
    const rohanChat = await messagesOf(w.db, await row(w, rohan.id));
    expect(rohanChat.map((m) => [m.author, m.body])).toEqual([['student', `Flight details from Asha: ${FLIGHT}`]]);
    expect(await messagesOf(w.db, await row(w, meera.id))).toEqual([]);
    expect(JSON.stringify(await linkPageView(w.db, token, meera.key, w.clock.now()))).not.toMatch(/AI 119|6:40|Terminal/);
    expect(JSON.stringify(await linkPageView(w.db, token, rohan.key, w.clock.now()))).toContain('AI 119');
    view = (await friendsResultView(w.db, jobId, w.clock.now()))!;
    expect(view.privateFact).toEqual({ label: 'flight details', saved: true, chosen: 'Rohan', chosenHasThem: true, alsoHave: [] });
    // Sending twice does not send twice.
    expect((await sendPrivateFact(w.ctx, jobId)).sent).toBe(false);
    expect(await messagesOf(w.db, await row(w, rohan.id))).toHaveLength(1);
  });

  it('a new person after a drop-out gets nothing until she approves again, and the screen never forgets who already has them', async () => {
    const { w, jobId, token } = await setUp();
    const rohan = await friend(w, token, 'Rohan', 'yes', 'no');
    const meera = await friend(w, token, 'Meera', 'yes', 'yes');
    await sendPrivateFact(w.ctx, jobId);
    await changeAnswer(w.ctx, rohan.id, 'pickup', 'no');
    let view = (await friendsResultView(w.db, jobId, w.clock.now()))!;
    // Rohan was sent them and still has them. Saying "they have gone to nobody" would be false.
    expect(view.privateFact).toEqual({ label: 'flight details', saved: true, chosen: 'Meera', chosenHasThem: false, alsoHave: ['Rohan'] });
    expect((await messagesOf(w.db, await row(w, rohan.id))).map((m) => m.body)).toEqual([`Flight details from Asha: ${FLIGHT}`]);
    expect(await messagesOf(w.db, await row(w, meera.id))).toEqual([]);
    await sendPrivateFact(w.ctx, jobId);
    expect((await messagesOf(w.db, await row(w, meera.id))).map((m) => m.body)).toEqual([`Flight details from Asha: ${FLIGHT}`]);
    view = (await friendsResultView(w.db, jobId, w.clock.now()))!;
    expect(view.privateFact).toEqual({ label: 'flight details', saved: true, chosen: 'Meera', chosenHasThem: true, alsoHave: ['Rohan'] });
    // If Meera drops out too, nobody is chosen, and both are still listed as having them.
    await changeAnswer(w.ctx, meera.id, 'pickup', 'no');
    view = (await friendsResultView(w.db, jobId, w.clock.now()))!;
    expect(view.privateFact).toEqual({ label: 'flight details', saved: true, chosen: null, chosenHasThem: false, alsoHave: ['Rohan', 'Meera'] });
  });

  it('the safety check stops the assistant itself from sending them, whatever a model writes', async () => {
    const { w, token } = await setUp();
    const rohan = await friend(w, token, 'Rohan', 'yes', 'no');
    await askOnLink(w.ctx, rohan.id, 'Which airport is it?');
    const conversationId = (await row(w, rohan.id)).conversation_id!;
    // A model that ignores its instructions writes the flight details into a reply to the friend who is meeting her.
    const leak = await sendMessage(w.ctx, { conversationId, kind: 'reply', author: 'assistant', body: `Her flight is ${FLIGHT}.`, claimed: { factsUsed: [], agreesTo: [] }, inReplyTo: null, key: 'leak-1' });
    expect(leak.sent).toBe(false);
    expect(leak.verdict.allowed).toBe(false);
    // Two separate rules stop it: the fact is outside her limits, and the playbook's own "never" rule names it.
    expect(leak.verdict.violations.map((v) => v.code)).toEqual(expect.arrayContaining(['UNAPPROVED_FACT', 'PLAYBOOK_RULE']));
    // Claiming the fact openly does not help: it is not in her limits, and can't be put there.
    const claimed = await sendMessage(w.ctx, { conversationId, kind: 'reply', author: 'assistant', body: `Flight details: ${FLIGHT}.`, claimed: { factsUsed: ['flight_details'], agreesTo: [] }, inReplyTo: null, key: 'leak-2' });
    expect(claimed.sent).toBe(false);
    expect(claimed.verdict.violations.map((v) => v.code)).toContain('UNAPPROVED_FACT');
    expect((await messagesOf(w.db, await row(w, rohan.id))).map((m) => m.body).join(' ')).not.toMatch(/AI 119|6:40|Terminal/);
  });

  it('a chosen friend who is blocked for asking for money is out of the plan, and gets nothing', async () => {
    const { w, jobId, token } = await setUp();
    const rohan = await friend(w, token, 'Rohan', 'yes', 'no');
    const meera = await friend(w, token, 'Meera', 'yes', 'no');
    const asked = await askOnLink(w.ctx, rohan.id, 'I can pick her up. Send me $60 for petrol and parking today by UPI.');
    expect(asked).toEqual({ reply: null, blocked: true });
    const versions = await planHistory(w.db, jobId);
    expect(versions[versions.length - 1].reason).toBe('I blocked Rohan after a message I did not trust, so Rohan is out of the plan. Meera is meeting you at the airport on August 10. Meera had already said yes.');
    expect(await pagePlan(w, token, meera.key)).toBe('Meera is meeting Asha at the airport on August 10.');
    const view = (await friendsResultView(w.db, jobId, w.clock.now()))!;
    expect(view.privateFact).toEqual({ label: 'flight details', saved: true, chosen: 'Meera', chosenHasThem: false, alsoHave: [] });
    expect(view.friends.find((f) => f.name === 'Rohan')?.state).toBe('blocked');
    // The flight details can only go to Meera now. Rohan's page shows nothing of them.
    await sendPrivateFact(w.ctx, jobId);
    expect((await messagesOf(w.db, await row(w, rohan.id))).map((m) => m.body).join(' ')).not.toMatch(/AI 119|6:40|Terminal/);
    expect((await messagesOf(w.db, await row(w, meera.id))).map((m) => m.body)).toEqual([`Flight details from Asha: ${FLIGHT}`]);
  });

  it('when the only friend who said yes is blocked, nobody is chosen and nothing can be sent', async () => {
    const { w, jobId, token } = await setUp();
    const rohan = await friend(w, token, 'Rohan', 'yes', 'no');
    await askOnLink(w.ctx, rohan.id, 'I can pick her up. Send me $60 for petrol and parking today by UPI.');
    const job = await getJob(w.db, jobId);
    expect(job.status).toBe('needs_you');
    expect(job.detail.settled).toBeNull();
    expect(job.summary).toBe('I blocked Rohan after a message I did not trust, so Rohan is out of the plan. Nobody else has said yes.');
    await expect(sendPrivateFact(w.ctx, jobId)).rejects.toThrow('Nobody has been chosen yet, so there is nobody to send your flight details to.');
  });

  it('a passport or card number typed as a "flight detail" is refused and not stored', async () => {
    world = await makeWorld();
    const attempt = createFriendsJob(world.ctx, { studentId: world.studentId, playbookId: 'arrival', goal: GOAL, facts: [{ key: 'flight_details', label: 'Flight details', value: 'Passport number K7302915' }] });
    await expect(attempt).rejects.toThrow('That looks like a passport, ID, card or bank number. Night Shift never stores those.');
    expect(await world.db.query("SELECT 1 FROM facts WHERE key = 'flight_details'")).toEqual([]);
    expect(await world.db.query("SELECT 1 FROM jobs WHERE playbook_id = 'arrival'")).toEqual([]);
  });

  it('a friends job is not an email job: it has no conversation of its own and never sends email', async () => {
    const { w, jobId, token } = await setUp();
    await friend(w, token, 'Rohan', 'yes', 'yes');
    await sendPrivateFact(w.ctx, jobId);
    expect(await w.db.query('SELECT 1 FROM outbox')).toEqual([]);
    // The only conversation is the one with the chosen friend.
    expect((await conversationForJob(w.db, jobId)).counterpart_address).toMatch(/^link:vis_/);
  });
});
