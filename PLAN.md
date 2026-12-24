# Night Shift: the plan

Written at the start of the overnight run. Tonight's scope comes from `OVERNIGHT.md`. Everything outside it is left as an interface with a local test version.

## What gets built, in order

Part A first: (1) setup, database, clock; (2) the policy checker; (3) the agent loop; (4) simulated people and the 120-conversation test set with a results page; (5) the 12 designed screens on real app data; (6) the full flow as a browser test; (7) the friend link and roommates; (8) demo night. Then Part B as far as the night allows: deadlines, check-in logic, facts and visa screens, playbooks 4 to 8, bank finder.

`npm run verify` exists from the first commit and runs seven checks in the order `OVERNIGHT.md` gives. A skipped test fails it.

## How the pieces fit

```
student ──▶ handoff ──▶ plan (model) ──▶ night brief (student approves limits + first message)
                                              │
                         queue: send first message when their office is open
                                              │
their reply ─▶ READ (model) ─▶ REPLAN (model, max 3 a night) ─▶ CHECK LIMITS (code)
            ─▶ WRITE (model, sees approved facts only) ─▶ SAFETY CHECK (2nd model call + policy checker, code)
            ─▶ SEND (once, through the outbox)        └─ blocked? ─▶ fixed holding note + item for the morning
                                              │
                         every step is written to the decision log in plain English
```

Three rules hold the design together:

1. **The model never sees a fact it may not share.** It is given only the facts approved for that one job. A fact it never saw can't leak through a clever email.
2. **The policy checker reads the draft's actual words.** It does not trust what the model says it used. It scans for the literal values of every fact not approved for this job, for the shapes of passports, government IDs, cards and bank details, for days, times and amounts that aren't in the limits, and for any promise to pay, sign or accept.
3. **Code can only make a decision more careful.** It can turn a reply into a hold or a wake-up. It can never turn a hold into a reply.

## Data model

One local PostgreSQL database (PGlite, in `.data/`). Plain SQL, kept compatible with ordinary PostgreSQL.

| Table | What it holds |
|---|---|
| `students` | Name, the two time zones and cities, wake and check-in times, how proactive the agent may be, the pronoun the student chose |
| `facts` | What the student told the app. Each is `normal`, `student_id` (shareable only when switched on for a job) or `locked` (never shared) |
| `jobs` | One handoff: playbook, goal in the student's words, status, the approved night brief (limits), the approved first message |
| `plan_versions` | Every version of a job's plan as structured steps with branches, with the reason for each change |
| `conversations` | The other side's name and address, the private reply address for this one conversation, their working hours |
| `messages` | Every message in or out, with a unique send key so nothing can go twice |
| `outbox` | What the local email adapter "delivered". Keyed by the same send key |
| `blocked_drafts` | Drafts the checker refused, with the reasons. Never sent |
| `decision_log` | One row per step (read, replan, check limits, write, safety check, send, hold, wake, flag…) in plain English |
| `items` | What the morning report shows: decisions, questions, wake-ups, flags, settled results |
| `queue` | The durable job queue: scheduled sends, incoming replies, follow-ups, the two daily check-ins |
| `control` | The "stop everything" switch |
| `sim_clock` | The simulated time, so a night can run in seconds |
| `model_usage` | Every model call with tokens and cost, for the spending cap and the cost-per-day figure |
| `lookups`, `dependencies`, `wake_events` | Things looked up with their source, one job waiting on another, wake-ups |
| `links`, `link_visitors`, `link_answers`, `link_messages` | The friend and roommate link: long random address, expiry, off switch, per-visitor and per-link message limits |
| `deadlines`, `suggestions`, `dismissed_kinds`, `reminders`, `visa_steps` | Part B |

## Folders

```
playbooks/            one validated settings file per situation (the five parts from the brief)
testset/              the simulated conversations and their expected results
src/core/             plain code with no AI: types, clock, time zones, policy checker, plan changes, comparisons
src/adapters/         every outside service behind an interface, each with a local test version:
                      model (scripted stand-in / Claude), email out, email in, web lookups, notifier
src/server/           database, queue, the agent loop, the night runner, simulated people, screen data
src/app/              the screens and API routes (Next.js)
src/components/       shared screen parts
tests/unit            policy checker, time zones, clock, database, plan changes
tests/sim             the 120 conversations and the other simulated test sets
tests/browser         the full flow, accessibility on every screen, and the screenshot taker
scripts/              verify, seed, helper runners
report/               verify output, screenshots, test results
design/               reference only, never imported
```

## Screens

| # | Screen | Address | Light or dark |
|---|---|---|---|
| 1 | Tonight (live status) | `/tonight` | dark |
| 2 | Handoff | `/handoff` | dark |
| 3 | The agent's plan | `/jobs/[id]/plan` | dark |
| 4 | Night brief | `/jobs/[id]/brief` | dark |
| 5 | The agent at work | `/jobs/[id]` | dark |
| 6 | Conversation with decision log | `/jobs/[id]/conversation` | dark |
| 7 | Morning report | `/morning` | light |
| 8 | Evening check-in | `/check-in` | dark |
| 9 | Link page (what a friend sees) | `/l/[token]` | sky |
| 10 | Roommate shortlist | `/jobs/[id]/shortlist` | light |
| 11 | Bank finder | `/banks` | light |
| 12 | Demo night | `/demo` | dark, desktop first |
| 13 | Deadlines | `/deadlines` | light (not designed yet) |
| 14 | Visa alerts | `/visa` | light (not designed yet) |
| 15 | My facts and limits | `/facts` | light (not designed yet) |
| – | Test results | `/results` | light |

Screens read from the database. The example night (Asha, the registrar, the bank, the roommates) is produced by running those three scenarios through the real agent loop on the test clock, so every status line, step and time on screen comes from the decision log.

## Running cost

Tonight: **$0**. There is no key in `.env.local`, so the scripted stand-in runs and no model is called. The database and everything else is local.

With a real model, one reply costs three calls: read-and-decide, write, and the claim check. A typical night for one job is one plan call plus one to four replies. The token counts and the dollar figure per night are in `DECISIONS.md` under "Cost", filled in from the official pricing page when the Claude adapter was written. The app records every call in `model_usage`, stops calling the model when the cap is reached (default $5 per process), and falls back to holding notes.

## What I would change in the brief

1. **Don't run live model calls on the public demo.** Demo night should replay recorded runs of the real loop. It costs nothing, can't be abused, and never shows a visitor a bad model day. Tonight it does exactly that.
2. **The second model call is not a safety control.** The brief lists it as step 3 of the agent design. I keep it, but the thing that actually stops a leak is the code checker reading the draft. A model checking a model can be talked round by the same email.
3. **Count holding notes inside the four-reply limit.** Otherwise a sender can make the agent send a holding note for ever.
4. **Ask for the student's pronoun instead of writing "she".** The disclosure line says "while she is offline". The app stores what the student chose and defaults to "they".
5. **"Wake me" needs a real channel.** A browser can't reliably wake someone at 3 AM. It needs a phone call or a push notification through a native wrapper, which is out of scope. Tonight a wake-up is recorded and shown, and that gap is stated on the screen.
6. **Times in section 6 don't match the designs.** The brief has the registrar replying at 2:40 AM. The designs show 1:10 AM. I followed the designs. Also, Friday 5 PM in New York in July is Saturday 2:30 AM in Mumbai, not 3:30 (the brief's own note says so). The app computes it.
7. **A queue table is enough for now.** The brief asks for PostgreSQL plus a durable job queue. Tonight the queue is a table with a unique key per job and a status. On real PostgreSQL I would keep the table and add `FOR UPDATE SKIP LOCKED` workers (or pg-boss) rather than add a second system.
8. **Roommate photos.** The brief says photos appear after both say yes. I would leave photo upload out of version 1 entirely: it adds moderation and storage duties for little gain. Tonight there are room pictures only.
