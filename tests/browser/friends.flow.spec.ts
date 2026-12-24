// Playbook 8 in the browser: a plan with friends on the shared link. The student
// makes one link, friends answer two questions, the agent settles on a friend who
// said yes, moves to another when one drops out, and her flight details reach only
// the friend meeting her, when she presses the button herself.
import { expect, test, type Browser, type Page } from '@playwright/test';
import { expectNoSidewaysScroll, resetExample } from './helpers';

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

test('arrival: one link, a friend who says yes is chosen, a drop-out moves the plan, and flight details go only to the friend meeting her', async ({ page, browser }) => {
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
  await expect(page.getByText('They are never on the link and never go to the group.')).toBeVisible();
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
  await expect(page.getByTestId('private-state')).toContainText('They have not gone to anyone. Only Rohan will see them');
  await page.getByRole('button', { name: 'Send Rohan my flight details' }).click();
  await expect(page.getByTestId('private-state')).toContainText('You sent them to Rohan. Only Rohan can see them.');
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
  await expect(page.getByTestId('private-state')).toContainText('They have not gone to anyone. Only Meera will see them');
  await expect(page.getByTestId('post-back')).toContainText('Meera is meeting me at the airport on August 10.');

  // The job's usual address leads to the same screen, and the link screen shows the new plan.
  const jobId = new URL(resultUrl).pathname.split('/').pop()!;
  await page.goto(`/jobs/${jobId}`);
  await expect(page).toHaveURL(resultUrl);
  await page.getByRole('link', { name: 'See the link and its off switch' }).click();
  await expect(page.getByTestId('link-summary')).toContainText('Meera is meeting you at the airport on August 10.');

  // The off switch closes the page for everyone.
  await page.getByRole('button', { name: 'Switch it off' }).click();
  await expect(page.getByText('This link is switched off. Nobody can answer or ask anything through it.')).toBeVisible();
  await meera.reload();
  await expect(meera.getByRole('heading', { level: 1 })).toHaveText('This link is switched off.');
});

test('arrival: when the only friend who said yes drops out, it waits for her in the morning, and picks up again when someone else says yes', async ({ page, browser }) => {
  const path = await makeLink(page);
  const rohan = await friendPage(browser, page);
  await answerBoth(rohan, path, 'Rohan', 'yes', 'no');
  await rohan.getByRole('radio', { name: "No, I can't", exact: true }).check();
  await rohan.getByRole('button', { name: 'Update my answers' }).click();
  await expect(rohan.getByTestId('page-plan')).toHaveText('Nothing is settled yet. This page shows the plan as soon as there is one.');

  await page.getByRole('link', { name: 'See who answered' }).click();
  await expect(page.getByTestId('plan')).toHaveText('Nothing is settled yet.');
  await expect(page.getByTestId('needs-you')).toHaveText("This needs you. Rohan can't meet you at the airport any more, and nobody else has said yes.");
  await expect(page.getByTestId('private-state')).toContainText('Nobody has been chosen yet, so they stay with you.');
  await expect(page.getByRole('button', { name: /^Send .* my flight details$/ })).toHaveCount(0);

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
  await expect(page.getByTestId('private-state')).toContainText('Nobody has been chosen yet, so they stay with you.');
  await expect(page.getByTestId('post-back')).toHaveCount(0);

  // A page that is not a friends playbook does not exist here.
  const missing = await page.goto('/friends/new?playbook=bank');
  expect(missing?.status()).toBe(404);
});
