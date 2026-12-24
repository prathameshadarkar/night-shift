# Overnight run

I'm asleep, so don't stop to ask me anything. Make the sensible choice, write it in `DECISIONS.md` with one line on why, and keep going. If something is truly blocked, record it, skip it and move to the next item.

## How to work
1. Write `PLAN.md`: data model, folders, screens, running cost, and what you'd change in the brief. Then start building.
2. Keep `PROGRESS.md` up to date with the checklist below. Tick an item only after its check has passed.
3. Run `git init`, then commit after every item with a clear message. No remote.
4. Work in order. Finish Part A completely before Part B.
5. If the same problem fails three different fixes, write down what you tried, leave that feature out cleanly and move on.

## Setup choices already made
- Next.js, TypeScript, npm, Vitest for unit tests and Playwright for browser tests.
- Use PGlite (Postgres that runs inside Node) for local data, so nothing needs installing on this Mac. Keep the SQL compatible with normal Postgres.
- Put every outside service behind an interface with a local test version: email out, email in, the AI model, the clock, web lookups. The clock must be controllable so tests can run a whole night in seconds.
- **AI model:** the app reads its key from `NIGHT_SHIFT_API_KEY` in `.env.local`.
  - If a key is there, run the test set against the real model, with a hard cap of **$5 in total** for tonight enforced in code. Record actual spend.
  - If there's no key, use a scripted stand-in, and say clearly in the app, results page and report that **the AI itself has not been tested yet**. Never present stand-in results as the agent's accuracy.
  - Provide `env.example` listing the variables, with no values.

## Part A: must be finished tonight
- [ ] A1. `PLAN.md`, project setup, database, controllable clock
- [ ] A2. Policy checker with unit tests, including attempts to share locked data, exceed limits, send twice and act after "stop everything"
- [ ] A3. Agent loop: plan with branches, read, replan, check limits, write, safety check, send, and a decision log
- [ ] A4. Simulated people and the 120-conversation test set from section 8, with a results page that shows failures as well as passes
- [ ] A5. The 12 designed screens, working with real app data and matching `design/screens/` at the same sizes. They must also work at 360px wide and on a laptop
- [ ] A6. The full flow in a browser test: check-in, handoff, plan, limits, night runs on the test clock, agent stops at the passport request, morning report
- [ ] A7. Friend link and roommates, with the equal-treatment test on the 10 matched pairs
- [ ] A8. Demo night with scenarios 1 to 3, no login, playing in about 60 seconds

## Part B: only after Part A passes
- [ ] B1. Deadlines, with the 40-email test and time zone tests including India and daylight saving changes
- [ ] B2. Evening check-in logic, with the 40-situation test
- [ ] B3. My facts and limits, and the visa checklist and reminders screen (sample data, labelled)
- [ ] B4. Playbooks 4 to 8 with their simulated tests
- [ ] B5. Bank finder screens with sample data, labelled as samples

## Not tonight
Real Gmail, real inbound email, WhatsApp or iMessage tests with real people, live bank facts, live visa pages, deployment, payments. Build the interface where the brief needs one, and stop there.

## The check that decides if it's done
Create `npm run verify`. It must run, in this order, and stop on any failure: type check, lint, unit tests, simulated conversations, browser tests, accessibility checks on every screen, production build. Skipped tests count as failures.

Before finishing:
1. Run `npm run verify` from a clean install and show the output.
2. Start the app, open every screen, take screenshots into `report/screens/` and compare each with the design. Fix what doesn't match.
3. Review your own work as a stranger would: look for security holes, dead buttons and claims that aren't true. Fix what you find and run `npm run verify` again.

## Leave me `MORNING-REPORT.md`
One page, in plain language:
- **Try it now:** the exact commands to start the app and what to click first
- What works, and what doesn't
- Test results with real counts, including every failure
- Whether the real AI model was tested, and what it cost
- Anything skipped, and why
- Decisions you made that I should check, most important first
- 10 test conversations I should review by hand, with the expected answers
- What to do next, in order, including which accounts or keys you need from me
