# Progress

An item is ticked only after its check has passed. The check and its result are written under the item.

## Part A: must be finished tonight

- [x] A1. `PLAN.md`, project setup, database, controllable clock
  - Check: `npm run typecheck` gave no errors. `npm run test:unit` passed: 3 files, 83 tests, 0 skipped. The clock tests run a whole night instantly and refuse to go backwards. The database tests create every table in PGlite, store JSON and times, and roll back a failed transaction.
- [x] A2. Policy checker with unit tests, including attempts to share locked data, exceed limits, send twice and act after "stop everything"
  - Check: `tests/unit/policy.test.ts` passed inside the same run (83 of 83). It covers: passport, bank, card and government ID numbers by value and by shape; a locked fact a brief wrongly marks shareable; facts approved only for another job; days, times and amounts outside the limits; pay, sign and accept; the same message twice; the fifth message of a night; stop everything (agent, holding note and the student's own message); unknown senders; a missing assistant line; signing as the student.
- [x] A3. Agent loop: plan with branches, read, replan, check limits, write, safety check, send, and a decision log
  - Check: `npm run test:unit` passed: 4 files, 102 tests, 0 skipped (19 of them in `tests/unit/agent.test.ts`). The registrar night runs on the test clock and matches the designed screens to the minute: first email 9:31 PM, their reply 1:10 AM, the agent's answer 1:12 AM, the passport request 1:25 AM, the holding note 1:26 AM. The log shows the six steps in order. Also covered: stop everything with a reply already prepared, the same job run twice after a crash, the four-message limit, three plan changes then a hold, an unknown sender, hidden instructions, a wake-up, one follow-up on silence, take over, and a reply the checker refuses.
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

## Before finishing

- [ ] `npm run verify` from a clean install, output saved in `report/verify-output.txt`
- [ ] Every screen opened and screenshotted into `report/screens/`, compared with the design
- [ ] Self-review as a stranger: security holes, dead buttons, untrue claims
- [ ] `MORNING-REPORT.md` complete
