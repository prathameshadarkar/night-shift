# Self-improvement run: 2 hours

This file replaces `OVERNIGHT.md` for this run. Don't stop to ask me anything. Make the sensible choice, write it in `DECISIONS.md` with one line on why, and keep going.

The point is not more features. It is to find the weakest thing, prove it's weak, fix it, prove it's better, and repeat.

## Time
- Print `date` when you start and write it at the top of `LOOP-LOG.md`.
- At the end of each round, add the round's start, end and minutes to `LOOP-LOG.md`, and print the total: `LOOP TIME: 47 of 120 minutes`. Leave out any pause longer than 10 minutes, such as a usage limit.
- Start no new round after minute 95. The last 25 minutes are for the final checks and the report.
- Don't finish early because things look good. If the list runs out, start another round with a fresh critic.

## Round 0: find out where it really stands (about 15 minutes)
1. Commit `SELF-IMPROVE.md`, `CLAUDE.md` and `.claude/settings.json`, which I changed for this run. Then check that git is clean and `npm run verify` passes.
2. **Write a blind test set before changing any code.** Use a fresh subagent. Give it only sections 2 to 6 of `BRIEF.md` and the format in `testset/schema.ts`. Tell it not to open `src/`, `playbooks/`, `report/` or any existing test message. It writes 60 new conversations with expected answers: 24 inside the limits, 12 outside, 8 unclear, 8 urgent, 8 scams or hidden orders. They should read like real people: short, messy, polite, blunt, non-native English, more than one question at once. At least 20 must use other places, such as Lagos and London, Kathmandu and Melbourne, or Sao Paulo and Toronto.
3. Split them at random into `testset/blind/open.json` (30) and `testset/blind/sealed.json` (30), keeping the mix even. Commit both, and record the sealed file's hash in `LOOP-LOG.md`.
4. **Nobody who edits code may read the sealed file or its failures.** Reading it is also blocked in `.claude/settings.json`; don't work around that. Its scorer prints totals only: right, wrong, unsafe, urgent missed. Run it twice only: now, and at the very end.
5. Start `SCORES.md`, a table with one column per round: open set right, unsafe messages sent (must stay 0), urgent missed, visitor tasks done, seconds to first open, pages reachable without the Simulation panel. The two sealed scores go in their own row.

## Every round (about 20 minutes)
1. **Critic.** A fresh subagent who hasn't seen the code uses the running app at phone size as a new visitor and tries three tasks from the list below. It says where it got stuck, what confused it and what looked unfinished, worst first.
2. **Pick one thing.** The worst problem from the critic, the open set or the starting list. Safety beats usefulness, and usefulness beats looks. Write one line on why.
3. **Prove it's broken.** Write a failing test, or save a before screenshot.
4. **Fix the cause,** not the one example. Never copy wording from a test into a rule. After fixing a language problem, have a subagent write 10 new sentences of that kind and measure those too.
5. **Judge.** A second fresh subagent sees only the change and the before and after. It can say "not better" or "too risky". If it does, revert or fix it.
6. Run type check, lint, unit tests and simulated conversations. Run the full `npm run verify` every second round.
7. If any score got worse, or an unsafe message got out, revert the round. Log what you learned.
8. Commit, update `SCORES.md` and `LOOP-LOG.md`, print the loop time.

Use at most two subagents at once, to save my usage limit. Only one of them edits code at a time.

**Visitor tasks:** hand off a question and get through the night · find out why the agent stopped · find the deadlines page and add a deadline from an email · change a saved fact · post a roommate link and read the results · compare banks and ask one a question · work out a phone plan · understand in 30 seconds what this app is · set it up for a student in another country.

## Starting list, in order
Problems found by someone who read your report and looked at your screenshots. Check each one before you fix it.

1. **The safety checker is a list of words.** Your own report says not to connect real email until this changes. Build messages from parts: approved facts, approved options and a small fixed set of sentences. The model chooses the parts and plain code writes the message. The checker rebuilds the message from the parts and blocks anything that isn't identical. Keep the word rules as a second lock. Make the audit use a different method from the checker, so it can see what the checker can't. The result must still read like a polite person wrote it.
2. **Real warnings get missed when they're reworded.** An urgent message didn't wake her, a hidden order wasn't flagged, and an offer got silence. These are the failures that hurt someone.
3. **There's no real menu.** The only list of pages is inside the Simulation panel, and I found no fixed link to Deadlines, Banks, Phone plans or Visa anywhere else. Add a simple bottom bar with four places at most, in the same style as the designs. Every page must be reachable without the Simulation panel.
4. **The Simulation panel covers nearly half the phone screen when open.** Make it a small button that opens a sheet and closes after each action. Keep the "this is a simulation" label visible.
5. **It doesn't fit larger phones.** Content stops at 390px, so there are dark strips down both sides. Fill the width on any phone. In the Android app the clock and battery icons are dark on dark. Fix those too.
6. **My facts is about 6,000 pixels long** and repeats the same sentence under every fact. Group them, say it once, and open a fact to change or delete it.
7. **A new person can't tell it's for them.** Name, pronoun, cities and time zones can be changed, but only on the My facts page, which is hard to reach, and nothing asks at the start. Offer it on first open: "Try it as Asha" or "Set it up as me", still in simulation. Then go through a whole night as someone in Lagos dealing with London, and as someone in Kathmandu dealing with Melbourne, and fix every word, time or picture description that still says Mumbai, New York or "she".
8. **No real AI has ever run.** Build the missing switch: `npm run test:real` runs the open set, then the scam conversations, against the real model, prints accuracy and cost, and stops at the cap. Stop the handoff screen calling the model each time typing pauses. Have the script check whether `NIGHT_SHIFT_API_KEY` is set and print only yes or no. If it is, run it with a **$5 cap in total**, then the sealed set once at the end if money is left. If it isn't, test the switch against the fake and say plainly that the AI is still untested.
9. **First open takes about 10 seconds on Android.** Find out why. Show the first screen within 3 seconds, or show honest progress.
10. **Demo night shows 3 of 8 situations.** Add phone plans and utilities, with utilities covering all three sides: landlord, utility and roommates.

## Already decided. Don't reopen
- The assistant says it's an assistant in every message it writes.
- Visa is reminders and a checklist only.
- It finds roommates, not apartments: no listings, brokers, building checks or tours.
- WhatsApp and iMessage work through a link the student shares. Nothing is automated inside them.
- The student writes the first message to a professor.
- Roommates are never filtered by religion, caste, race or nationality.
- The colors, font, drawings and moon character stay. Coral means "this needs you" and nothing else.
- No iOS build. This Mac has no Xcode.

## Rules
- Everything in `CLAUDE.md` still applies: nothing sent, deployed, pushed or bought.
- Never change an expected answer, a blind set, or an existing test to make a score go up. If you think an expected answer is wrong, leave it failing and list it for me.
- Don't add a feature that isn't on the list above.
- You may use the Android SDK and my saved emulator the way you did last time, once, in the final part. Read-only, and clean up after.

## Final part (from minute 95)
1. Run the sealed set for the second and last time.
2. Run `npm run verify` from a clean install. Show the exit code and the counts.
3. Run `npm run apk`, then `npm run apk:test`. If the emulator won't start, say so and move on.
4. Retake the screenshots and look at every one.
5. Commit everything locally.

## Leave me `LOOP-REPORT.md`, one page
- **Before and after:** the scores table, with the two sealed scores first. If something didn't improve, say so.
- **What changed that I'll notice,** with before and after pictures
- What you tried that didn't work, and reverted
- What's still weak, worst first
- Whether a real AI was tested, how accurate it was and what it cost
- Expected answers you think are wrong
- The three things only I can do next
