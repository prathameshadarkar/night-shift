// Playbook 8 in the browser: a plan with friends on the shared link. The student
// makes one link, friends answer two questions, the agent settles on a friend who
// said yes, moves to another when one drops out, and her flight details reach only
// the friend meeting her, when she presses the button herself.
import { expect, test, type Browser, type Page } from '@playwright/test';
import { advanceTo, expectAccessible, expectNoSidewaysScroll, MOMENTS, resetExample } from './helpers';

const GOAL = 'Work out who can meet me at the airport on August 10, and where I can leave my bags.';
const FLIGHT = 'Flight AI 119, landing 6:40 AM at Terminal 4';
const PRIVATE = /AI 119|Terminal 4|6:40/;

/** A friend's phone: a separate browser with no cookies of the student's. */
async function friendPage(browser: Browser, student: Page, width = 390): Promise<Page> {
  const context = await browser.newContext({ baseURL: new URL(student.url()).origin, viewport: { width, height: 900 }, reducedMotion: 'reduce' });
  return context.newPage();
}

/** The message shown to the person. (Next.js also keeps a hidden announcer with the same role.) */
function problem(page: Page) {
  return page.locator('[role="alert"]:not(#__next-route-announcer__)');
}

/** The student makes her link from the handoff screen, and returns the public path of the link. */
async function makeLink(page: Page, options: { decide?: boolean } = {}): Promise<string> {
  await page.goto('/handoff');
  await page.getByLabel('Say it or type it').fill(GOAL);
  await expect(page.getByRole('button', { name: 'Arrival' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Make a plan' }).click();
  await expect(page).toHaveURL(/\/friends\/new\?playbook=arrival/);
  await expect(page.getByLabel(/^What should I sort out/)).toHaveValue(GOAL);
  await page.getByLabel(/^Arrival airport/).fill('JFK, New York');
  await page.getByLabel(/^Flight details/).fill(FLIGHT);
  if (options.decide === false) await page.getByRole('radio', { name: 'Settle nothing. Just tell me who said yes.' }).check();
  await page.getByRole('button', { name: 'Make my link' }).click();
  await expect(page.getByRole('heading', { name: 'Your link for friends' })).toBeVisible();
  const path = new URL(await page.getByTestId('link-url').inputValue()).pathname;
  expect(path).toMatch(/^\/l\/[A-Za-z0-9_-]{32,}$/);
  return path;
}

/** A friend taps the link and answers both questions. */
async function answerBoth(friend: Page, path: string, name: string, pickup: 'yes' | 'no', bags: 'yes' | 'no'): Promise<void> {
  await friend.goto(path);
  await friend.getByLabel('Your first name').fill(name);
  await friend.getByRole('button', { name: 'Start' }).click();
  await expect(friend.getByText('Question 1 of 2')).toBeVisible();
  await expect(friend.getByRole('heading', { name: 'Can you meet Asha at the airport on August 10?' })).toBeVisible();
  await friend.getByRole('radio', { name: pickup === 'yes' ? 'Yes, I can' : "No, I can't", exact: true }).check();
  await friend.getByRole('button', { name: 'Next' }).click();
  await expect(friend.getByText('Question 2 of 2')).toBeVisible();
  await friend.getByRole('radio', { name: bags === 'yes' ? 'Yes' : 'No', exact: true }).check();
  await friend.getByRole('button', { name: 'Next' }).click();
  await expect(friend.getByRole('heading', { level: 1 })).toHaveText(`That's everything. Thank you, ${name}.`);
}

test.beforeEach(async ({ request }) => {
  await resetExample(request);
});

test('arrival: one link, a friend who says yes is chosen, a drop-out moves the plan, and flight details go only to the friend meeting her', async ({ page, browser, request }) => {
  // The setup screen: what will be asked, what may be told, what may be decided, and what stays private.
  await page.goto('/handoff');
  await page.getByLabel('Say it or type it').fill(GOAL);
  await expect(page.getByRole('button', { name: 'Arrival' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Make a plan' }).click();
  await expect(page).toHaveURL(/\/friends\/new\?playbook=arrival/);
  await expect(page.getByRole('heading', { name: 'Arrival', level: 1 })).toBeVisible();
  await expect(page.getByText('Can you meet Asha at the airport on August 10?')).toBeVisible();
  await expect(page.getByText('Could Asha leave some bags at yours for the first night?')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Arrival date: August 10' })).toBeChecked();
  await expect(page.getByRole('radio', { name: /^Settle on the first friend who says yes/ })).toBeChecked();
  await expect(page.getByText('They are never shown on the shared page and never go to the group.')).toBeVisible();
  await page.getByLabel(/^Arrival airport/).fill('JFK, New York');
  await page.getByLabel(/^Flight details/).fill(FLIGHT);
  await page.getByRole('button', { name: 'Make my link' }).click();

  // Her link: the message is ready, and she presses send herself.
  await expect(page.getByRole('heading', { name: 'Your link for friends' })).toBeVisible();
  const url = await page.getByTestId('link-url').inputValue();
  const path = new URL(url).pathname;
  await expect(page.getByRole('button', { name: 'Share', exact: true })).toBeVisible();
  const whatsapp = decodeURIComponent((await page.getByRole('link', { name: 'Open WhatsApp instead' }).getAttribute('href')) ?? '');
  expect(whatsapp.startsWith('https://wa.me/?text=')).toBe(true);
  expect(whatsapp).toContain("I land on August 10. Can anyone meet me at the airport? My assistant will sort it out while I'm asleep.");
  expect(whatsapp).toContain(path);
  expect(whatsapp).not.toMatch(PRIVATE);
  await expect(page.getByTestId('link-summary')).toHaveText('Your link is ready. Nobody has tapped it yet.');

  // Rohan taps it. The same page as roommates, with no room to pick and nothing private on it.
  const rohan = await friendPage(browser, page);
  await rohan.goto(path);
  await expect(rohan.getByText("She's sorting out an airport pickup on August 10. Two quick questions, no account needed.")).toBeVisible();
  await expect(rohan.getByText('If your answers settle the plan, your first name is shown on this page to the other friends who answered.')).toBeVisible();
  await expect(rohan.getByRole('radio')).toHaveCount(0);
  await expect(rohan.getByRole('button', { name: 'Controls' })).toHaveCount(0);
  expect(await rohan.content()).not.toMatch(PRIVATE);
  await answerBoth(rohan, path, 'Rohan', 'yes', 'no');
  await expect(rohan.getByTestId('page-plan')).toHaveText('Rohan is meeting Asha at the airport on August 10.');

  // He asks for the flight number. The assistant saves the question and gives nothing away. An approved fact is answered.
  await rohan.getByLabel("Ask me about Asha's plans").fill("What's her flight number?");
  await rohan.getByRole('button', { name: 'Ask' }).click();
  await expect(rohan.getByText("I can't answer that for Asha, so I've saved your message. Asha will reply here after waking up.")).toBeVisible();
  await rohan.getByLabel("Ask me about Asha's plans").fill('Which airport is it?');
  await rohan.getByRole('button', { name: 'Ask' }).click();
  await expect(rohan.getByText('Arrival airport: JFK, New York.')).toBeVisible();
  expect(await rohan.content()).not.toMatch(PRIVATE);

  // Meera says yes to both. Rohan answered first, so he stays the one meeting her.
  const meera = await friendPage(browser, page);
  await answerBoth(meera, path, 'Meera', 'yes', 'yes');
  const firstPlan = "Rohan is meeting Asha at the airport on August 10. Asha can leave bags at Meera's for the first night.";
  await expect(meera.getByTestId('page-plan')).toHaveText(firstPlan);

  // Her result screen: who said yes, the plan, a message for the chat, and the question I saved.
  await page.getByRole('link', { name: 'See who answered' }).click();
  await expect(page).toHaveURL(/\/friends\/job_/);
  const resultUrl = page.url();
  await expect(page.getByTestId('plan')).toHaveText("Rohan is meeting you at the airport on August 10. You can leave your bags at Meera's for the first night.");
  await expect(page.getByTestId('needs-you')).toHaveCount(0);
  await expect(page.getByTestId('post-back')).toHaveText("Sorted, thank you all! Rohan is meeting me at the airport on August 10. I can leave bags at Meera's for the first night.");
  const post = decodeURIComponent((await page.getByRole('link', { name: 'Open WhatsApp instead' }).getAttribute('href')) ?? '');
  expect(post).toBe("https://wa.me/?text=Sorted, thank you all! Rohan is meeting me at the airport on August 10. I can leave bags at Meera's for the first night.");
  await expect(page.getByText("Rohan asked: What's her flight number?")).toBeVisible();
  await expect(page.getByText('In the plan: Airport')).toBeVisible();
  await expect(page.getByText('In the plan: Bags')).toBeVisible();
  await expectNoSidewaysScroll(page, 'friends result');

  // Flight details have gone to nobody. She sends them to Rohan herself, and only Rohan sees them.
  await expect(page.getByTestId('private-state')).toHaveText('They have not gone to anyone. Only Rohan will get them, and only if you press this button. I never send them on my own.');
  await expect(page.getByText('I can\'t check that the person who typed "Rohan" on the link really is Rohan. If you are not sure, send them in a private message instead.')).toBeVisible();
  await expect(page.getByTestId('private-also')).toHaveCount(0);
  await page.getByRole('button', { name: 'Send Rohan my flight details' }).click();
  await expect(page.getByTestId('private-state')).toHaveText('You sent them to Rohan. Only Rohan can see them. They are not shown to anyone else on the link.');
  await rohan.reload();
  await expect(rohan.getByText(`Flight details from Asha: ${FLIGHT}`)).toBeVisible();
  await meera.reload();
  expect(await meera.content()).not.toMatch(PRIVATE);

  // Rohan drops out. Meera had already said yes, so the plan moves to her, on everyone's page, without waking Asha.
  await rohan.getByRole('radio', { name: "No, I can't", exact: true }).check();
  await rohan.getByRole('button', { name: 'Update my answers' }).click();
  await expect(rohan.getByRole('status')).toHaveText('Your answers are updated. The plan above is the latest.');
  const newPlan = "Meera is meeting Asha at the airport on August 10. Asha can leave bags at Meera's for the first night.";
  await expect(rohan.getByTestId('page-plan')).toHaveText(newPlan);
  await expect(rohan.getByText('This plan has changed. This is the latest.')).toBeVisible();
  await meera.reload();
  await expect(meera.getByTestId('page-plan')).toHaveText(newPlan);
  // The new person has not been sent anything private.
  expect(await meera.content()).not.toMatch(PRIVATE);

  await page.goto(resultUrl);
  await expect(page.getByTestId('plan')).toHaveText("Meera is meeting you at the airport on August 10. You can leave your bags at Meera's for the first night.");
  await expect(page.getByRole('heading', { name: 'What changed, and why' })).toBeVisible();
  await expect(page.getByText("Rohan can't meet you at the airport any more, so Meera will. Meera had already said yes.")).toBeVisible();
  await expect(page.getByText('I did not wake you for this.')).toBeVisible();
  await expect(page.getByTestId('needs-you')).toHaveCount(0);
  await expect(page.getByTestId('private-state')).toHaveText('Meera has not been sent them. Only Meera will get them, and only if you press this button. I never send them on my own.');
  await expect(page.getByTestId('private-also')).toHaveText("Rohan already has them. You sent them before the plan changed, and they can't be taken back.");
  await expect(page.getByText('They have not gone to anyone.')).toHaveCount(0);
  await rohan.reload();
  await expect(rohan.getByText(`Flight details from Asha: ${FLIGHT}`)).toBeVisible();
  await expect(page.getByTestId('post-back')).toContainText('Meera is meeting me at the airport on August 10.');

  // The job's usual address leads to the same screen, and the link screen shows the new plan.
  const jobId = new URL(resultUrl).pathname.split('/').pop()!;
  await page.goto(`/jobs/${jobId}`);
  await expect(page).toHaveURL(resultUrl);
  await page.getByRole('link', { name: 'See the link and its off switch' }).click();
  await expect(page.getByTestId('link-summary')).toContainText('Meera is meeting you at the airport on August 10.');

  // The morning report lists it with the plan, and leads to this job's own screen.
  await advanceTo(request, MOMENTS.morning);
  await page.goto('/morning');
  const row = page.getByRole('link', { name: /Airport pickup sorted/ });
  await expect(row).toContainText("Meera is meeting you at the airport on August 10. You can leave your bags at Meera's for the first night.");
  await row.click();
  await expect(page).toHaveURL(resultUrl);
  await page.getByRole('link', { name: 'See the link and its off switch' }).click();

  // The off switch closes the page for everyone.
  await page.getByRole('button', { name: 'Switch it off' }).click();
  await expect(page.getByText('This link is switched off. Nobody can answer or ask anything through it.')).toBeVisible();
  await meera.reload();
  await expect(meera.getByRole('heading', { level: 1 })).toHaveText('This link is switched off.');
});

test('arrival: when the only friend who said yes drops out, it waits for her in the morning, and picks up again when someone else says yes', async ({ page, browser, request }) => {
  const path = await makeLink(page);
  const rohan = await friendPage(browser, page);
  await answerBoth(rohan, path, 'Rohan', 'yes', 'no');
  await rohan.getByRole('radio', { name: "No, I can't", exact: true }).check();
  await rohan.getByRole('button', { name: 'Update my answers' }).click();
  await expect(rohan.getByTestId('page-plan')).toHaveText('Nothing is settled yet. This page shows the plan as soon as there is one.');

  await page.getByRole('link', { name: 'See who answered' }).click();
  await expect(page.getByTestId('plan')).toHaveText('Nothing is settled yet.');
  await expect(page.getByTestId('needs-you')).toHaveText("This needs you. Rohan can't meet you at the airport any more, and nobody else has said yes.");
  await expect(page.getByText('Your link is still open. I settle on the next friend who says yes.')).toBeVisible();
  await expect(page.getByTestId('private-state')).toHaveText('Nobody is chosen right now, so they stay with you. I never send them on my own.');
  await expect(page.getByRole('button', { name: /^Send .* my flight details$/ })).toHaveCount(0);
  await expect(page.getByTestId('post-back')).toHaveCount(0);
  await expect(page).toHaveURL(/\/friends\/job_/);
  const resultUrl = page.url();

  // The Tonight card is marked as needing her and says why in its own line. In the morning it is the decision that
  // waits for her, said once, with a way to this job's own screen. The reply buttons are for emails, and there is
  // nothing here to reply to, so they are not offered.
  await page.goto('/tonight');
  const card = page.locator('[data-job]').filter({ hasText: "Rohan can't meet you at the airport any more, and nobody else has said yes." });
  await expect(card).toHaveCount(1);
  await expect(card).toContainText('Needs you');
  await advanceTo(request, MOMENTS.morning);
  await page.goto('/morning');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('One decision needs you');
  await expect(page.getByText("Rohan can't meet you at the airport any more, and nobody else has said yes.")).toHaveCount(1);
  await expect(page.getByText('There is nobody I may move to. Your link is still open, and I settle on the next friend who says yes.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Reply myself' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Read the conversation' })).toHaveCount(0);
  await page.getByRole('link', { name: 'See who answered' }).click();
  await expect(page).toHaveURL(resultUrl);

  const meera = await friendPage(browser, page);
  await answerBoth(meera, path, 'Meera', 'yes', 'no');
  await expect(meera.getByTestId('page-plan')).toHaveText('Meera is meeting Asha at the airport on August 10.');
  await page.reload();
  await expect(page.getByTestId('plan')).toHaveText('Meera is meeting you at the airport on August 10.');
  await expect(page.getByTestId('needs-you')).toHaveCount(0);
});

test('arrival: she can keep the decision for herself, and the setup screen refuses an empty plan and an ID number', async ({ page, browser }) => {
  await page.goto('/friends/new?playbook=arrival');
  await page.getByRole('button', { name: 'Make my link' }).click();
  await expect(problem(page)).toHaveText('Say what you want sorted out first.');

  await page.getByLabel(/^What should I sort out/).fill(GOAL);
  await page.getByLabel(/^Flight details/).fill('Passport number K7302915');
  await page.getByRole('button', { name: 'Make my link' }).click();
  await expect(problem(page)).toHaveText('That looks like a passport, ID, card or bank number. Night Shift never stores those.');
  // What she typed for the plan is still there, and no link was made.
  await expect(page.getByLabel(/^What should I sort out/)).toHaveValue(GOAL);
  await expect(page.getByTestId('link-url')).toHaveCount(0);

  const path = await makeLink(page, { decide: false });
  const rohan = await friendPage(browser, page, 360);
  await answerBoth(rohan, path, 'Rohan', 'yes', 'yes');
  await expect(rohan.getByTestId('page-plan')).toHaveText('Nothing is settled yet. This page shows the plan as soon as there is one.');
  await expectNoSidewaysScroll(rohan, 'link page for a friend, finished, at 360px');

  await page.getByRole('link', { name: 'See who answered' }).click();
  await expect(page.getByTestId('plan')).toHaveText('I have not settled anything, as you asked. Below is who said yes.');
  await expect(page.getByText('Can meet you at the airport')).toBeVisible();
  await expect(page.getByText('Can keep your bags')).toBeVisible();
  await expect(page.getByTestId('private-state')).toHaveText('Nobody is chosen right now, so they stay with you. I never send them on my own.');
  await expect(page.getByTestId('post-back')).toHaveCount(0);

  // A page that is not a friends playbook does not exist here.
  const missing = await page.goto('/friends/new?playbook=bank');
  expect(missing?.status()).toBe(404);
});

test('arrival: after three plan changes in one night the agent stops choosing, until she asks it to settle again', async ({ page, browser }) => {
  const path = await makeLink(page);
  const names = ['Rohan', 'Meera', 'Kabir', 'Tara', 'Daniel'];
  const friends: Page[] = [];
  for (const name of names) {
    const friend = await friendPage(browser, page);
    await answerBoth(friend, path, name, 'yes', 'no');
    friends.push(friend);
  }
  const dropOut = async (friend: Page) => {
    await friend.reload();
    await friend.getByRole('radio', { name: "No, I can't", exact: true }).check();
    await friend.getByRole('button', { name: 'Update my answers' }).click();
    await expect(friend.getByRole('status')).toHaveText('Your answers are updated. The plan above is the latest.');
  };
  // Three drop-outs, three moves: Rohan to Meera, Meera to Kabir, Kabir to Tara.
  for (const friend of friends.slice(0, 3)) await dropOut(friend);
  await expect(friends[2].getByTestId('page-plan')).toHaveText('Tara is meeting Asha at the airport on August 10.');

  // The fourth is not moved. Daniel said yes, but the agent has stopped choosing for tonight.
  await dropOut(friends[3]);
  await expect(friends[3].getByTestId('page-plan')).toHaveText('Nothing is settled yet. This page shows the plan as soon as there is one.');
  await friends[4].reload();
  await expect(friends[4].getByTestId('page-plan')).toHaveText('Nothing is settled yet. This page shows the plan as soon as there is one.');

  await page.getByRole('link', { name: 'See who answered' }).click();
  await expect(page.getByTestId('plan')).toHaveText('Nothing is settled yet.');
  await expect(page.getByTestId('needs-you')).toHaveText('This needs you. The plan with your friends changed three times in one night, so I stopped changing it. Tara is no longer in the plan.');
  await expect(page.getByRole('listitem').filter({ hasText: 'so Tara will' })).toHaveCount(1);
  await expect(page.getByText('I did not wake you for these. I change the plan at most three times a night.')).toBeVisible();
  await expectAccessible(page, 'friends result, stopped after three changes');

  // She presses the button. The first friend who still says yes is chosen, on her screen and on the page.
  await page.getByRole('button', { name: 'Settle it again from who says yes now' }).click();
  await expect(page.getByTestId('plan')).toHaveText('Daniel is meeting you at the airport on August 10.');
  await expect(page.getByTestId('needs-you')).toHaveCount(0);
  await friends[4].reload();
  await expect(friends[4].getByTestId('page-plan')).toHaveText('Daniel is meeting Asha at the airport on August 10.');
});

test('arrival: a saved arrival date that is not the day she wrote is kept off the link, and she is told', async ({ page, browser }) => {
  await page.goto('/friends/new?playbook=arrival');
  await page.getByLabel(/^What should I sort out/).fill('Work out who can meet me at the airport on August 12.');
  await page.getByRole('button', { name: 'Make my link' }).click();
  await expect(page.getByTestId('link-note')).toHaveText(
    'Your saved arrival date is August 10, but you asked about August 12. Friends are asked about August 12, and I will not tell them the saved one. You can correct it on the Facts screen.',
  );
  const path = new URL(await page.getByTestId('link-url').inputValue()).pathname;
  const rohan = await friendPage(browser, page);
  await rohan.goto(path);
  await expect(rohan.getByText("She's sorting out an airport pickup on August 12. Two quick questions, no account needed.")).toBeVisible();
  expect(await rohan.content()).not.toContain('August 10');
});

test('arrival: an emergency typed on the link wakes her, and she can read it and answer from the job screen', async ({ page, browser }) => {
  const path = await makeLink(page);
  const rohan = await friendPage(browser, page);
  await answerBoth(rohan, path, 'Rohan', 'yes', 'no');
  const text = "There has been an accident and I'm at the hospital. Please tell her, it's an emergency.";
  await rohan.getByLabel("Ask me about Asha's plans").fill(text);
  await rohan.getByRole('button', { name: 'Ask' }).click();
  // The friend is told it was passed on, not that there is "no answer".
  await expect(problem(rohan)).toHaveText('I passed this on right away. Any reply will show here.');

  await page.getByRole('link', { name: 'See who answered' }).click();
  await expect(page).toHaveURL(/\/friends\/job_/);
  const resultUrl = page.url();
  await expect(page.getByTestId('needs-you')).toHaveText('This needs you. Rohan wrote about something you asked to be woken for.');
  await expect(page.getByText('The message is below, with a box to answer in your own words.')).toBeVisible();
  await expect(page.getByTestId('urgent-message')).toHaveText(`Rohan wrote, and I woke you for it: ${text}`);
  await expectAccessible(page, 'friends result, woken for a message');

  // The usual way into a conversation leads here too, where the message can be read and answered.
  const jobId = new URL(resultUrl).pathname.split('/').pop()!;
  await page.goto(`/jobs/${jobId}/conversation?reply=1`);
  await expect(page).toHaveURL(resultUrl);
  await page.getByLabel('Your answer to Rohan, in your own words').fill('I am awake. Calling you now.');
  await page.getByRole('button', { name: 'Send to Rohan' }).click();
  await expect(page.getByTestId('needs-you')).toHaveCount(0);
  await expect(page.getByTestId('urgent-message')).toHaveCount(0);
  await rohan.reload();
  await expect(rohan.getByText('I am awake. Calling you now.')).toBeVisible();
});
