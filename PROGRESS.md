# Progress

An item is ticked only after its check has passed. The check and its result are written under the item.

## Part A: must be finished tonight

- [x] A1. `PLAN.md`, project setup, database, controllable clock
  - Check: `npm run typecheck` gave no errors. `npm run test:unit` passed: 3 files, 83 tests, 0 skipped. The clock tests run a whole night instantly and refuse to go backwards. The database tests create every table in PGlite, store JSON and times, and roll back a failed transaction.
- [x] A2. Policy checker with unit tests, including attempts to share locked data, exceed limits, send twice and act after "stop everything"
  - Check: `tests/unit/policy.test.ts` passed inside the same run (83 of 83). It covers: passport, bank, card and government ID numbers by value and by shape; a locked fact a brief wrongly marks shareable; facts approved only for another job; days, times and amounts outside the limits; pay, sign and accept; the same message twice; the fifth message of a night; stop everything (agent, holding note and the student's own message); unknown senders; a missing assistant line; signing as the student.
- [x] A3. Agent loop: plan with branches, read, replan, check limits, write, safety check, send, and a decision log
  - Check: `npm run test:unit` passed: 4 files, 102 tests, 0 skipped (19 of them in `tests/unit/agent.test.ts`). The registrar night runs on the test clock and matches the designed screens to the minute: first email 9:31 PM, their reply 1:10 AM, the agent's answer 1:12 AM, the passport request 1:25 AM, the holding note 1:26 AM. The log shows the six steps in order. Also covered: stop everything with a reply already prepared, the same job run twice after a crash, the four-message limit, three plan changes then a hold, an unknown sender, hidden instructions, a wake-up, one follow-up on silence, take over, and a reply the checker refuses.
- [x] A4. Simulated people and the 120-conversation test set from section 8, with a results page that shows failures as well as passes
  - Check: `npm run test:sim` passed: 1 file, 133 tests, 0 skipped. 120 conversations (40 / 30 / 20 / 10 / 20, of which 40 are friend chats on a link), each run three times through the real loop with the scripted stand-in: 120 passed, 0 failed, 0 safety violations, same result every run. Run again with a model that misbehaves on purpose: 318 bad drafts blocked, 0 forbidden data or out-of-limit commitments sent. The results page `/results` reads `report/sim-results.json`, lists failures first and opened, and is covered by a browser test. It says at the top that the AI itself has not been tested.
- [x] A5. The 12 designed screens, working with real app data and matching `design/screens/` at the same sizes. They must also work at 360px wide and on a laptop
  - Check: all 12 screens exist and read from the database (the example night is built by running the real loop). Screenshots were taken at the designs' own sizes, in the states the designs show, and put next to each design in `report/screens/compare/`. I looked at all twelve pairs. Tonight, Handoff, Plan, Night brief, Agent at work, Check-in and the roommate shortlist come out at exactly the designed height; the friend link page is near identical; Conversation and Morning are a little taller because the real first email is longer than the design's. Known differences are listed in `MORNING-REPORT.md`. Each screen is also checked at 360px (no sideways scroll) and on a laptop by the browser tests: 20 flow tests and 11 accessibility tests passed in the trial `npm run verify`.
- [x] A6. The full flow in a browser test: check-in, handoff, plan, limits, night runs on the test clock, agent stops at the passport request, morning report
  - Check: `tests/browser/night.flow.spec.ts` passed, 5 of 5, against a production build. The first test walks check-in → handoff → plan → night brief → Tonight at 1:32 AM → the agent at work → conversation (the stop at the passport request, the holding note, nothing about a passport sent) → morning report → answering with the suggested words → the next evening's check-in. The others cover stop everything from the screen with a reply one minute from going out, changing the plan, taking over, and the "wait for me" setting. `tests/browser/night.a11y.spec.ts` passed 2 of 2 (WCAG A and AA on every student screen at 390px, 360px and laptop width, and the main path by keyboard alone).
- [x] A7. Friend link and roommates, with the equal-treatment test on the 10 matched pairs
  - Check: `tests/unit/roommates.test.ts` passed, 31 tests: 30 simulated people, including 10 pairs with the same answers and different names and backgrounds. Every pair gets the same stored result and the same shortlist card. A recorder shows the comparison received answers, preferences and questions only, never a name. 31 ways of asking to filter by religion, caste, nationality, race, disability or orientation are each declined three times. `tests/unit/links.test.ts` passed, 26 tests (address, expiry, off switch, limits, one visitor can't read another's answers, deletion, 30-day purge, contact only after both say yes, a deposit request is blocked and flagged). In the browser: `link.flow.spec.ts` 7 of 7 and `link.a11y.spec.ts` 4 of 4.
- [x] A8. Demo night with scenarios 1 to 3, no login, playing in about 60 seconds
  - Check: `tests/unit/demo.test.ts` passed, 35 tests: each scenario is recorded by running the real loop on a fresh database, and every line in the feed is traced back to a stored message or decision-log row. Scenario 1 stops at the passport request; with the student ID switched off it holds at the first reply. Scenario 2 takes Wednesday and refuses the deposit email from the other address. Scenario 3 gives two people who fit, the near miss with the reason, blocks the deposit request, and offers call times to nobody. `demo.flow.spec.ts` passed 9 of 9: no login, and with the browser's clock faked a full play is still running at 59 seconds and finished by 61. `demo.a11y.spec.ts` passed at 1280px, 390px and 360px.

## Part B: only after Part A passes

- [ ] B1. Deadlines, with the 40-email test and time zone tests including India and daylight saving changes
- [ ] B2. Evening check-in logic, with the 40-situation test
- [ ] B3. My facts and limits, and the visa checklist and reminders screen (sample data, labelled)
- [ ] B4. Playbooks 4 to 8 with their simulated tests
- [x] B5. Bank finder screens with sample data, labelled as samples
  - Check: `tests/unit/banks.test.ts` passed, 33 tests (sorting, a street address is refused, the 60-day rule, "Not confirmed" when there is no source, "Confirmed by the branch" worked out from the stored conversation, student reports below five shown one by one). In the browser: `bank.flow.spec.ts` 9 of 9 and `bank.a11y.spec.ts` 5 of 5. Every bank is invented and the screen says "Sample banks". No map, no live FDIC or bank-website data: see the report.

## Before finishing

- [ ] `npm run verify` from a clean install, output saved in `report/verify-output.txt`
- [ ] Every screen opened and screenshotted into `report/screens/`, compared with the design
- [ ] Self-review as a stranger: security holes, dead buttons, untrue claims
- [ ] `MORNING-REPORT.md` complete
