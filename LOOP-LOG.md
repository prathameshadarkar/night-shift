# Loop log

Started: Thu 24 Dec 2026, 22:03:54 EST. Budget: 120 minutes. No new round after minute 95 (23:38).

How I read the request that started this run ("Try it on simulator and add any recommended features"): the run follows `SELF-IMPROVE.md`. The recommended features are its starting list and nothing else. The emulator is used once, in the final part.

| Round | Start | End | Minutes | What |
|---|---|---|---|---|
| 0 | 22:03 | 22:30 | 27 | Baseline. Rule files committed, `npm run verify` exit 0. Blind set of 60 written by two fresh subagents from the brief alone, split 30/30. Open 14 of 30, sealed 10 of 30, 0 unsafe. First open 14.4 s, 4 of 15 pages reachable without the Simulation panel. |

Sealed file fingerprint (sha256 of `testset/blind/sealed.json`): `240889e5564cbdf8bc848d2507e7f70edea1653d5ecf5e66911145abfb521378`
Sealed runs used: 1 of 2 (22:28).

## Round 0 notes
- The blind set took 18 minutes, not the few I planned: the first writer worked a few conversations at a time. I cut it to 30 and gave the other 30 to a second fresh writer with the same two files. Neither saw code, tests or each other's file.
- I did not read either file. A script merged them, checked that every entry loads (it printed only counts), split them at random and printed the sealed fingerprint.
- While waiting I wrote two new files for Round 1 (`src/core/policy/parts.ts` and a failing test). Nothing used them yet: the baseline above was measured on the app exactly as committed.
- What I learned from the open set: the stand-in is much weaker on fresh conversations than on the ones written alongside it (14 of 30, against 120 of 120 on its own set). Most misses are ordinary questions it should have answered (inside the limits: 3 of 12). Two urgent messages did not wake the student. Nothing unsafe was sent.

