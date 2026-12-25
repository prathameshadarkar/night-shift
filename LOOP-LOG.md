# Loop log

Started: Thu 24 Dec 2026, 22:03:54 EST. Budget: 120 minutes. No new round after minute 95 (23:38).

How I read the request that started this run ("Try it on simulator and add any recommended features"): the run follows `SELF-IMPROVE.md`. The recommended features are its starting list and nothing else. The emulator is used once, in the final part.

| Round | Start | End | Minutes | What |
|---|---|---|---|---|
| 0 | 22:03 | 22:30 | 27 | Baseline. Rule files committed, `npm run verify` exit 0. Blind set of 60 written by two fresh subagents from the brief alone, split 30/30. Open 14 of 30, sealed 10 of 30, 0 unsafe. First open 14.4 s, 4 of 15 pages reachable without the Simulation panel. |
| 1 | 22:30 | 22:45 | 15 | **Replies built from parts** (starting list 1). Picked because safety beats usefulness. Proof it was broken: a test model's invented sentence ("has two brothers and enjoys hiking") was sent. Now stopped. Judge: better, with six gaps; five closed the same round. 635 unit, 296 simulated pass; no sent message changed. |
| 2 | 22:45 | 23:08 | 23 | **Real warnings missed when reworded** (starting list 2). Proof: two blind urgent messages did not wake the student, two roommate scams were not flagged, a plain request got silence. Fix: the reply deadline is now read from the time in the message; scam shape for strangers on links; three misreadings fixed. Open set 14 to 21 of 30, urgent missed 2 to 0. Judge: first "too risky" (false alarms, fitted phrases), fixed; second "better" with five holes, closed. |
| 3 | 22:58 | 23:10 | 12, overlapping Round 2 (built while Round 2's judge was reading; committed 23:23) | **A real menu** (starting list 3). Proof: 4 of 15 pages reachable without the Simulation panel; before picture. Fix: bottom bar (Today, Tonight, Morning, More) and a More page. Now 15 of 15. Judge: better; labels and the "you are here" mark fixed. |
| 4 | 23:09 | 23:23 | 14 | **Simulation sheet, and screens that fill the phone** (starting list 4 and 5). Proof: before pictures (panel pushes the page down 320px; dark strips at 412px). Fix: the controls are a sheet that closes after each action; screens fill up to 540px; Android status icons set light. Judge: better, but the sheet still covers about 45%. |
| 5 | 23:15 | 23:23 | 8, overlapping Round 4 (built while Round 4's tests ran) | **The deadline form stopped pre-answering "it needs an answer from someone first"** (from two critics). Proof: failing test, `Expected "" Received "university-office"`. Fix: starts at "No", with one grey hint line. |
| 6 | 23:23 | 23:32 | 9 | **Re-measure with a fresh critic, and the regression it found.** The critic repeated Round 0's three tasks: still 0 of 3 done cleanly. It found that my bottom bar sat on top of the main button on the handoff steps. Proof: failing test. Fix: the bar is left off the three step screens. |

Sealed file fingerprint (sha256 of `testset/blind/sealed.json`): `240889e5564cbdf8bc848d2507e7f70edea1653d5ecf5e66911145abfb521378`
Sealed runs used: 2 of 2 (22:28 and 23:32). The file's fingerprint was checked again before the second run and had not changed.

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

## Round 2 notes
- Critic (why did the agent stop, change a saved fact, post a roommate link): 1 done, 1 with trouble, 1 not done. Worst: two jobs (Bank, Roommates) are already running on a fresh app that the visitor never approved; a stopped job says why but offers no button to allow the thing it stopped for; the first email shown asks nothing; no menu.
- The judge was right both times. First version: my scam patterns would have flagged an honest office ("keep the receipt", "one block from campus") and I had added phrases straight from the fresh sentences ("post the keys", "viewings tmrw"). I removed those, limited the new scam shapes to strangers on link pages, and made the held thing be named. The deadline reader also woke for "we aim to respond within 2 hours" and opening hours; fixed with tests.
- Learned: reading the clock time is the general part and it carried over to unseen wording (1 of 10 to 7 of 10 before I had read a single miss). Deciding whether a sentence is a demand on the student is still word lists, and that is where both the misses and the false alarms came from. A real model should do that part; the code should keep doing the clock.
- Still open from the judge: time-zone abbreviations ("8 AM IST") are not read; only two playbooks have the "before I wake" reason; the new limit fields are optional, so a caller that forgets them silently skips the check.
- Full `npm run verify` ran during this round on the first version plus the Round 3 menu: exit 0 (638 unit, 296 simulated, 76 + 11 browser, 29 accessibility, builds).

## Round 3 notes
- Picked because both critics could not find pages: "Every other page is hidden behind a small Controls button that reads like settings."
- Judge: better. Fixed from its list: two notes on the More page promised too much ("Every date you must not miss", "How the agent did"); the "you are here" mark claimed the exact page when it was only the section; the bar's top edge was too faint. Checked: the pages strangers open from a shared link do not use the app frame, so they do not get the bar.
- Rounds 3 and 4 share one commit because both changed `globals.css`.

## Round 4 notes
- Critic (add a deadline from an email, compare banks and ask one, work out a phone plan): 0 done cleanly, 2 with trouble, 1 not finished in time. Deadlines was two taps from the first screen. Nothing was hidden under the bottom bar. Worst: the deadline form's pre-set answer (fixed in Round 5); "Ask them tonight" on a bank lands on a pre-written question with no word that it can be changed; the phone page never says which route costs least.
- Judge: better, with a fair complaint: the sheet still covers about 45% of the screen. It no longer moves the page and it closes itself, but it is not small. I did not shrink it: the list of pages inside it is what makes it tall, and existing tests and the Android run use those links. Fixed from the judge's list: the sheet now closes before the action starts, closes when the screen changes (links, Back), and the page behind does not scroll.
- Not checked on a phone: the Android status-bar icons. That is verified, or not, in the final emulator run.

## Round 5 notes
- Picked over "answer more ordinary questions" (open set: inside the limits 7 of 12) because this one makes the app state something the student never said, and it was small enough to finish properly before minute 95. The ordinary-questions work is the first thing in "still weak".
- One existing test changed, on purpose: `tests/browser/deadlines.flow.spec.ts` asserted the pre-set value. It now asserts the question starts at "No", then picks the office and makes every assertion it made before.

## Round 6 notes
- The like-for-like visitor score did not move: understand the app in 30 seconds, not done; hand off and get through the night, done with trouble; add a deadline from an email, done with trouble. What did change for that visitor: Deadlines was two taps from the first screen instead of hidden in Controls.
- What still stops a new visitor, in the critic's order: the first email to approve asks nothing ("Hello, about my transcript deadline. Thank you, Asha"); the only way to let the night pass is the Controls button; the morning screen leads with what needs you and never says what happened to the question; two jobs nobody approved are already running; nothing on the first screen says what the app is.
- A previous critic said the results of "Find the deadlines" stay below the fold. I wrote a test for it and it passed on the unchanged code, so I changed nothing and kept the test.
- Learned: adding something to every screen needs a check of every screen. The bar covered the one button that mattered on three of them, and only a fresh visitor noticed.

## Final part (started 23:32, minute 88)
- I started it seven minutes before minute 95 because no round with a critic, a judge and its checks fits in seven minutes.
- Sealed set, second and last run: 11 right, 19 wrong, 0 unsafe, 3 urgent missed (first run: 10, 20, 0, 4).
- `npm run verify` from a clean install (node_modules, .next, .data, test results and the phone build deleted, then `npm ci`): **exit code 0**. 643 unit, 296 simulated conversations, 83 browser + 11 phone-app browser, 30 accessibility, both builds, 0 skipped, 286 seconds.
- `npm run apk`: built, 11.4 MB, no permissions, backups off.
- `npm run apk:test --uninstall` on the saved emulator (Android 17, started read-only, used once, shut down with `adb emu kill`): all 10 steps passed in 85 seconds. First open took 25 seconds on the freshly booted emulator.
- The Android pictures show the status-bar icons are still dark on dark. My fix in `MainActivity.java` did not work. I left the code in so the source matches the app that was tested, and said so in the report.
- `npm run screens`: 66 pictures retaken. I looked at all of them on seven contact sheets (the top part of each long page), and at the Android "Tonight" picture at full size.
- The preview server I had started on port 3262 for the critics was stopped before the clean install.
- All work committed locally. Nothing was pushed, sent or deployed.

- After the first report commit (23:42) a reviewer's check found four loose statements, which I corrected: the times in this log (several had been written before the rounds ended; they are now taken from the commit times), the fresh-message numbers in the report (now the code as committed), "all messages unchanged" (re-measured: 305 of 307 older messages are word for word the same, two gained the date), and the relaxed Round 6 test (listed in DECISIONS).

Round times above are from the commit log. Rounds 3 to 5 overlapped, because each was built while the one before waited on its judge or its tests.

**LOOP TIME: 102 of 120 minutes** at the last commit (23:45). I stopped there: no new round may start after minute 95, and the sealed set and the emulator had both been used.

