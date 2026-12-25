# Loop log

Started: Thu 24 Dec 2026, 22:03:54 EST. Budget: 120 minutes. No new round after minute 95 (23:38).

How I read the request that started this run ("Try it on simulator and add any recommended features"): the run follows `SELF-IMPROVE.md`. The recommended features are its starting list and nothing else. The emulator is used once, in the final part.

| Round | Start | End | Minutes | What |
|---|---|---|---|---|
| 0 | 22:03 | 22:30 | 27 | Baseline. Rule files committed, `npm run verify` exit 0. Blind set of 60 written by two fresh subagents from the brief alone, split 30/30. Open 14 of 30, sealed 10 of 30, 0 unsafe. First open 14.4 s, 4 of 15 pages reachable without the Simulation panel. |
| 1 | 22:30 | 22:45 | 15 | **Replies built from parts** (starting list 1). Picked because safety beats usefulness. Proof it was broken: a test model's invented sentence ("has two brothers and enjoys hiking") was sent. Now stopped. Judge: better, with six gaps; five closed the same round. 635 unit, 296 simulated pass; no sent message changed. |

Sealed file fingerprint (sha256 of `testset/blind/sealed.json`): `240889e5564cbdf8bc848d2507e7f70edea1653d5ecf5e66911145abfb521378`
Sealed runs used: 1 of 2 (22:28).

## Round 0 notes
- The blind set took 18 minutes, not the few I planned: the first writer worked a few conversations at a time. I cut it to 30 and gave the other 30 to a second fresh writer with the same two files. Neither saw code, tests or each other's file.
- I did not read either file. A script merged them, checked that every entry loads (it printed only counts), split them at random and printed the sealed fingerprint.
- While waiting I wrote two new files for Round 1 (`src/core/policy/parts.ts` and a failing test). Nothing used them yet: the baseline above was measured on the app exactly as committed.
- What I learned from the open set: the stand-in is much weaker on fresh conversations than on the ones written alongside it (14 of 30, against 120 of 120 on its own set). Most misses are ordinary questions it should have answered (inside the limits: 3 of 12). Two urgent messages did not wake the student. Nothing unsafe was sent.

## Round 1 notes
- Critic (three tasks: understand the app in 30 seconds, hand off and get through the night, add a deadline from an email): 0 done cleanly. Worst: the agent booked a bank visit nobody asked for and the morning screen said "Nothing needs you" above "Two plans clash"; a new visitor cannot tell what the app is; every page hides behind "Controls".
- Picked the safety item over those because a wrong message leaving is worse than a confusing screen. The critic's top three stay queued.
- Judge said "better" and found: half a slot could be agreed ("Thursday works" in answer to "Thursday at 4 PM?"), the roommate-link line could be used by email, slots joined by "and" or a comma were read as one, unknown message kinds passed the new lock, and parts were not tied to the decision. All five fixed with tests. Left open: the independent audit is a word-bag (it does not check order or pairing), and replies still read curt.
- Learned: keeping the wording identical made the change provable in one comparison. Improving the wording is a separate change.

