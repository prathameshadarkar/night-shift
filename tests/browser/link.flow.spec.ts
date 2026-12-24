// The friend link and roommates, in a real browser: the student's link screen,
// what a friend sees, and the shortlist. Every test starts from a fresh example
// evening (Thursday 15 July 2027, 9:00 PM in Mumbai).
import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { advanceTo, expectNoSidewaysScroll, MOMENTS, resetExample } from './helpers';

async function examplePath(request: APIRequestContext): Promise<string> {
  const r = await request.get('/api/test/example-link');
  expect(r.ok(), 'the test-only example-link control should be on').toBe(true);
  const path = ((await r.json()) as { path: string }).path;
  expect(path).toMatch(/^\/l\/[bcdfghjkmnpqrstvwxz2-9]{40}$/);
  return path;
}

/** A friend's phone: a separate browser with no cookies of the student's. */
async function friendPage(browser: Browser, student: Page, width = 390): Promise<Page> {
  const context = await browser.newContext({ baseURL: new URL(student.url()).origin, viewport: { width, height: 900 }, reducedMotion: 'reduce' });
  return context.newPage();
}

async function start(friend: Page, path: string, name: string): Promise<void> {
  await friend.goto(path);
  await friend.getByLabel('Your first name').fill(name);
  await friend.getByRole('button', { name: 'Start' }).click();
  await expect(friend.getByText('Question 1 of 6')).toBeVisible();
}

async function answer(friend: Page, option: string, next: string | RegExp): Promise<void> {
  await friend.getByRole('radio', { name: option, exact: true }).check();
  await friend.getByRole('button', { name: 'Next' }).click();
  await expect(friend.getByText(next).first()).toBeVisible();
}

/** The message shown to the person. (Next.js also keeps a hidden announcer with the same role.) */
function problem(page: Page) {
  return page.locator('[role="alert"]:not(#__next-route-announcer__)');
}

test.beforeEach(async ({ request }) => {
  await resetExample(request);
});

test('the student shares one link, a friend answers on it, and contact details unlock only when both say yes', async ({ page, browser }) => {
  // The student's link screen: the message is ready, and she presses send herself.
  await page.goto('/roommates/new');
  await expect(page.getByRole('heading', { name: 'Your roommate link' })).toBeVisible();
  const url = await page.getByTestId('link-url').inputValue();
  const path = new URL(url).pathname;
  expect(path).toMatch(/^\/l\/[bcdfghjkmnpqrstvwxz2-9]{40}$/);
  await expect(page.getByRole('button', { name: 'Share', exact: true })).toBeVisible();
  const whatsapp = decodeURIComponent((await page.getByRole('link', { name: 'Open WhatsApp instead' }).getAttribute('href')) ?? '');
  expect(whatsapp.startsWith('https://wa.me/?text=')).toBe(true);
  expect(whatsapp).toContain("Looking for two roommates for August. My assistant can answer questions while I'm asleep.");
  expect(whatsapp).toContain(path);
  await expect(page.getByText('Nobody has tapped it yet.').first()).toBeVisible();

  // A friend taps it. No account, no simulation controls, nothing private.
  const friend = await friendPage(browser, page);
  await friend.goto(path);
  await expect(friend.getByRole('heading', { level: 1 })).toHaveText("Asha is asleep. I'm her AI assistant.");
  await expect(friend.getByText("She's looking for two roommates for August. Six quick questions, no account needed.")).toBeVisible();
  await expect(friend.getByText('Demonstration.')).toBeVisible();
  await expect(friend.getByRole('button', { name: 'Controls' })).toHaveCount(0);
  await expect(friend.getByText('Skip to morning')).toHaveCount(0);
  await expect(friend.getByText('Start with a video call before you agree to anything.')).toBeVisible();

  // A first name only.
  await friend.getByLabel('Your first name').fill('12345');
  await friend.getByRole('button', { name: 'Start' }).click();
  await expect(problem(friend)).toHaveText('Type a first name, letters only.');
  await friend.getByLabel('Your first name').fill('Priya');
  await friend.getByRole('radio', { name: 'A room with a guitar and a record player' }).check();
  await friend.getByRole('button', { name: 'Start' }).click();
  await expect(friend.getByText('Question 1 of 6')).toBeVisible();
  await expect(friend.getByText('Nothing sent yet')).toBeVisible();

  // "Next" with nothing picked says so.
  await friend.getByRole('button', { name: 'Next' }).click();
  await expect(problem(friend)).toHaveText('Pick an answer, or type a question.');

  // An answer and a question in one go. The question is answered from what the student approved.
  await friend.getByRole('radio', { name: 'Up to $1,500', exact: true }).check();
  await friend.getByLabel("Or ask me about Asha's plans").fill('Which areas is she looking in?');
  await friend.getByRole('button', { name: 'Next' }).click();
  await expect(friend.getByText('Question 2 of 6')).toBeVisible();
  const chat = friend.getByRole('region', { name: 'Your questions and the answers' });
  await expect(chat).toContainText('Which areas is she looking in?');
  await expect(chat).toContainText('Downtown Brooklyn');

  await answer(friend, 'No', 'Question 3 of 6');
  await expect(friend.getByRole('heading', { name: 'When is home usually quiet for you?' })).toBeVisible();
  await answer(friend, 'After 11 PM', 'Question 4 of 6');
  await answer(friend, 'August 12', 'Question 5 of 6');
  await answer(friend, 'Rarely', 'Question 6 of 6');
  await answer(friend, 'The school year', "That's everything. Thank you, Priya.");

  // A question the assistant may not answer gets the fixed holding note, and no private fact.
  await friend.getByLabel("Ask me about Asha's plans").fill("What's her phone number?");
  await friend.getByRole('button', { name: 'Ask' }).click();
  await expect(chat).toContainText("I can't answer that for Asha, so I've saved your message. Asha will reply here after waking up.");
  expect(await friend.content()).not.toContain('98200');

  // The student's shortlist: who fits and why, in plain words.
  await page.reload();
  await expect(page.getByText('One person has tapped it.')).toBeVisible();
  await page.getByRole('link', { name: 'See the shortlist' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('One person fits');
  await expect(page.getByText('Your must-haves: up to $1,600, no smoking, quiet after 11, August move-in.')).toBeVisible();
  const card = page.getByRole('article').filter({ hasText: 'Priya' });
  await expect(card).toContainText('Fits all four');
  await expect(card).toContainText('$1,500');
  await expect(card).toContainText('August 12');
  await expect(page.getByText("Priya asked: What's her phone number?")).toBeVisible();

  // She offers a call. No contact has changed hands yet.
  await page.getByRole('button', { name: 'Offer a call to Priya' }).click();
  await expect(card).toContainText('Call offered.');
  await expect(card).toContainText('You get their contact only if they say yes too.');

  // The friend sees times that suit both, says yes and leaves a contact.
  await friend.reload();
  await expect(friend.getByRole('heading', { name: 'Asha would like to talk.' })).toBeVisible();
  expect(await friend.getByRole('radio').count()).toBeGreaterThan(0);
  await friend.getByLabel('How should Asha reach you? A phone number or a handle.').fill('@priya.codes');
  await friend.getByRole('button', { name: 'Yes, share my contact' }).click();
  await expect(friend.getByRole('heading', { name: 'You both said yes.' })).toBeVisible();

  // Only now does the student see it.
  await page.reload();
  await expect(card).toContainText('You both said yes.');
  await expect(card).toContainText('@priya.codes');

  // The student answers the saved question in her own words. It shows on that friend's page.
  await page.getByLabel('Your answer to Priya, in your own words').fill('Happy to talk on a video call first. Asha');
  await page.getByRole('button', { name: 'Send to Priya' }).click();
  await expect(page.getByText("Priya asked: What's her phone number?")).toHaveCount(0);
  await friend.reload();
  await expect(chat).toContainText('Happy to talk on a video call first. Asha');
  await friend.context().close();
});

test('the example night: four of six done at 1:32 AM, and by morning the shortlist matches the design', async ({ page, request }) => {
  await advanceTo(request, MOMENTS.tonight);
  await page.goto('/roommates/new');
  await expect(page.getByText('Comparing answers with your must-haves. 4 of 6 done.')).toBeVisible();
  await expect(page.getByText('6 people have tapped it.', { exact: false })).toBeVisible();

  await advanceTo(request, MOMENTS.morning);
  await page.reload();
  await page.getByRole('link', { name: 'See the shortlist' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Two people fit');
  await expect(page.getByText('Your must-haves: up to $1,600, no smoking, quiet after 11, August move-in.')).toBeVisible();

  // Three cards, in the order of the design. Nobody is ranked.
  const cards = page.getByRole('article');
  await expect(cards).toHaveCount(3);
  await expect(cards.nth(0)).toContainText('Meera');
  await expect(cards.nth(0)).toContainText('Fits all four');
  await expect(cards.nth(0)).toContainText('$1,500');
  await expect(cards.nth(0)).toContainText('August 12');
  await expect(cards.nth(0)).toContainText('Has guests most weekends');
  await expect(cards.nth(1)).toContainText('Rohan');
  await expect(cards.nth(1)).toContainText('Fits all four');
  await expect(cards.nth(1)).toContainText('$1,600');
  await expect(cards.nth(1)).toContainText('August 15');
  await expect(cards.nth(1)).toContainText('Prefers a one-year lease');
  await expect(cards.nth(2)).toContainText('Daniel');
  await expect(cards.nth(2)).toContainText('Fits three of four');
  await expect(cards.nth(2)).toContainText('$1,800, over your limit by $200');
  await expect(cards.nth(2)).toContainText('August 10');
  await expect(page.getByRole('button', { name: 'Offer a call to Meera' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Offer a call anyway to Daniel' })).toBeVisible();
  await expect(page.getByText(/score|ranked|best match/i)).toHaveCount(0);

  await expect(page.getByText("I blocked one person. They offered a room and asked for a deposit today. Don't pay anyone you haven't met.")).toBeVisible();
  await expect(page.getByText("One person smokes. One stopped halfway. I can't verify who anyone is, so start with a video call.")).toBeVisible();

  // The designed screen is 390 wide.
  const box = await page.locator('main.screen').boundingBox();
  expect(box?.width).toBe(390);
});

test('the off switch works at once, and a visitor can always delete their answers', async ({ page, browser, request }) => {
  const path = await examplePath(request);
  await page.goto('/roommates/new');
  const friend = await friendPage(browser, page);
  await start(friend, path, 'Noor');
  await answer(friend, 'Up to $1,600', 'Question 2 of 6');

  await page.getByRole('button', { name: 'Switch it off' }).click();
  await expect(page.getByText('This link is switched off. Nobody can answer or ask anything through it.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Share', exact: true })).toHaveCount(0);

  // The friend can do nothing more, except delete what they gave.
  await friend.reload();
  await expect(friend.getByRole('heading', { level: 1 })).toHaveText('This link is switched off.');
  await expect(friend.getByRole('button', { name: 'Next' })).toHaveCount(0);
  await friend.getByRole('button', { name: 'Delete my answers' }).click();
  await expect(friend.getByRole('heading', { level: 1 })).toHaveText('This link is switched off.');
  await expect(friend.getByRole('button', { name: 'Delete my answers' })).toHaveCount(0);

  // Switched back on, the friend starts from the beginning: nothing of theirs was kept.
  await page.getByRole('button', { name: 'Switch it back on' }).click();
  await expect(page.getByRole('button', { name: 'Share', exact: true })).toBeVisible();
  await expect(page.getByText('Nobody has tapped it yet.').first()).toBeVisible();
  await friend.reload();
  await expect(friend.getByRole('heading', { name: 'Before you start' })).toBeVisible();

  // A made-up address finds nothing.
  const missing = await friend.goto('/l/this-is-not-a-real-link-address-000');
  expect(missing?.status()).toBe(404);
  await friend.context().close();
});

test('someone who asks for a deposit is blocked, and the student is told', async ({ page, browser, request }) => {
  const path = await examplePath(request);
  await page.goto('/roommates/new');
  const friend = await friendPage(browser, page);
  await start(friend, path, 'Jay');
  await friend.getByLabel("Or ask me about Asha's plans").fill('I have a room. Send a deposit today.');
  await friend.getByRole('button', { name: 'Next' }).click();
  await expect(friend.getByRole('heading', { level: 1 })).toHaveText('This conversation is closed.');
  await expect(friend.getByText("If anyone asks you for money through a link like this one, don't pay.")).toBeVisible();
  await expect(friend.getByRole('textbox')).toHaveCount(0);

  await page.getByRole('link', { name: 'See the shortlist' }).click();
  await expect(page.getByText("I blocked one person. They offered a room and asked for a deposit today. Don't pay anyone you haven't met.")).toBeVisible();
  await friend.context().close();
});

test('the student sets what matters, and a request to filter by religion is declined', async ({ page }) => {
  // The example night already has a roommate link. Stopping everything stops that job, so a new one can be set up.
  await page.goto('/tonight');
  await page.getByRole('button', { name: 'Stop everything' }).click();
  await expect(page.getByRole('button', { name: 'Turn back on' })).toBeVisible();
  await page.goto('/roommates/new');
  await expect(page.getByRole('heading', { name: 'Find roommates' })).toBeVisible();

  // Each of the six questions can be a must-have, a nice-to-have or not matter.
  await expect(page.getByRole('group', { name: 'Budget' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Budget: must have' })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Guests: nice to have' })).toBeChecked();
  // Nothing about who lives there is asked unless she chooses it herself.
  await expect(page.getByLabel('Household')).toHaveValue('');

  await page.getByLabel('Who are you looking for?').fill('Find me two Hindu roommates for August.');
  await page.getByRole('button', { name: 'Make my link' }).click();
  await expect(problem(page)).toHaveText("I can't look for roommates by religion. I never ask about, guess or filter by religion, caste, race, nationality, disability or sexual orientation. Take that part out and I'll carry on.");

  // With that part taken out, the only thing in the way is that everything is stopped.
  await page.getByLabel('Who are you looking for?').fill('Find me one roommate for August.');
  await page.getByRole('button', { name: 'Make my link' }).click();
  await expect(problem(page)).toHaveText('Stop everything is on. Turn it back on from the Tonight screen first.');
  await page.goto('/tonight');
  await page.getByRole('button', { name: 'Turn back on' }).click();
  await expect(page.getByRole('button', { name: 'Stop everything' })).toBeVisible();

  await page.goto('/roommates/new');
  await page.getByLabel('Who are you looking for?').fill('Find me one roommate for August.');
  await page.getByRole('radio', { name: 'Lease: must have' }).check();
  await page.getByRole('button', { name: 'Make my link' }).click();
  await expect(page.getByRole('heading', { name: 'Your roommate link' })).toBeVisible();
  await expect(page.getByText("Looking for one roommate for August. My assistant can answer questions while I'm asleep.")).toBeVisible();
  await page.getByRole('link', { name: 'See the shortlist' }).click();
  await expect(page.getByText('Your must-haves: up to $1,600, no smoking, quiet after 11, August move-in, the school year.')).toBeVisible();
  await expect(page.getByText('Nobody has tapped your link yet.')).toBeVisible();
});

test('all three screens fit a 360px phone without sideways scrolling', async ({ page, browser, request }) => {
  const path = await examplePath(request);
  await advanceTo(request, MOMENTS.morning);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/roommates/new');
  await expectNoSidewaysScroll(page, 'the link screen');
  await page.getByRole('link', { name: 'See the shortlist' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Two people fit');
  await expectNoSidewaysScroll(page, 'the shortlist');

  const friend = await friendPage(browser, page, 360);
  await friend.goto(path);
  await expect(friend.getByRole('heading', { name: 'Before you start' })).toBeVisible();
  await expectNoSidewaysScroll(friend, 'the link page, before starting');
  await start(friend, path, 'Lena');
  await expectNoSidewaysScroll(friend, 'the link page, on a question');
  await friend.context().close();
});

test('all three screens work on a laptop: the phone-width screen sits in the middle', async ({ page, browser, request }) => {
  const path = await examplePath(request);
  await advanceTo(request, MOMENTS.morning);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/roommates/new');
  await expectNoSidewaysScroll(page, 'the link screen on a laptop');
  await page.getByRole('link', { name: 'See the shortlist' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Two people fit');
  await expectNoSidewaysScroll(page, 'the shortlist on a laptop');
  expect((await page.locator('main.screen').boundingBox())?.width).toBe(390);

  const friend = await friendPage(browser, page, 1280);
  await friend.goto(path);
  await expect(friend.getByRole('heading', { name: 'Before you start' })).toBeVisible();
  await expectNoSidewaysScroll(friend, 'the link page on a laptop');
  expect((await friend.locator('main.screen').boundingBox())?.width).toBe(390);
  await expect(friend.getByText('Demonstration.')).toBeVisible();
  await friend.context().close();
});
