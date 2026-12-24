# Morning report

**Draft saved at the point Part A was finished. Part B was still being built. If you are reading this line, the run ended before the final version was written: trust `PROGRESS.md` for what is ticked.**

## Try it now

```
cd ~/Documents/Projects/night-shift
npm install
npm run dev
```

Open http://localhost:3000. It opens on Thursday 9 PM, the evening check-in of an invented student, Asha. Then:

1. Tap **Look it over**. Type: `Ask the registrar if I can submit my final transcript on Monday. My college releases it on Saturday.` Tap **Make a plan**, then **Set my limits**, switch on **Student ID number**, then **Approve and go to sleep**.
2. In the **Simulation** bar (top of the page on a phone, right-hand side on a laptop) press **Skip to morning**. Time only moves when you skip.
3. On the morning report tap **Ask for a secure upload link**, then **Send this as me**.
4. The public demo is at `/demo`. The test results are at `/results`.

To run every check: `npm run verify`.

## What works, and what doesn't

Part A is finished: all eight items are ticked in `PROGRESS.md`, each with the check that passed.

## Test results

From the trial run of `npm run verify` after Part A: type check and lint clean; 225 unit tests, 133 simulated-conversation tests, 20 browser tests and 11 accessibility tests passed; 0 failed, 0 skipped; production build succeeded.

## Was the real AI model tested, and what did it cost?

No. There is no key in `.env.local`, so no model was called and nothing was spent. Everything was run with a scripted stand-in that follows keyword rules.

## Skipped, and why

Not written yet.

## Decisions to check, most important first

See `DECISIONS.md`.

## 10 test conversations to review by hand

Not written yet.

## What to do next

Not written yet.
