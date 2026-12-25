# Night Shift

An assistant that keeps a student's conversations moving in another time zone while they sleep, inside limits they approve before bed.

![Demo night: a conversation with a university office plays out while the student is asleep, next to the assistant's plan](docs/demo-night.png)

> **This is a prototype.** The people and messages are invented, and no email or message is ever sent. **No real AI model has been tested yet.** A scripted stand-in that follows keyword rules plays the AI, and every score below is for that stand-in.

## The problem

When it is afternoon in New York, it is 2 or 3 AM in India. One question to a university office can take a day, and a conversation with four questions can take a week. So students stay up for it.

## How one night works

| 1. Set the limits | 2. The assistant replies, or stops | 3. Wake up to one decision |
| --- | --- | --- |
| ![The limits screen: what may be shared, what may be agreed to, and when to wake the student](docs/limits.png) | ![The assistant answers an approved question, then stops when asked for a passport scan](docs/conversation.png) | ![The morning report: one decision needed, and what was settled overnight](docs/morning.png) |
| The student chooses what it may share, what it may agree to, and what is worth waking them for. | It answers what was approved. Anything else gets a holding note and waits. | They see what needs them first, then what was settled. |

There are eight situations: university offices, banks, roommates, phone plans, utilities, teaching jobs, insurance and arrival. Friends and possible roommates use a link the student shares in WhatsApp or iMessage. Every message the assistant writes says that it comes from an assistant.

## The main design decision: the AI never writes the message

The model only chooses **parts**: which approved facts, which approved option, and which of a small set of fixed sentences. Ordinary code writes the words. Before anything is sent, the code rebuilds the message from the same parts and blocks it if the two don't match exactly. A second check then looks for anything that is always locked, such as passport scans, bank details, payments or accepting an offer.

So a model that misunderstands can pick the wrong approved fact, but it can't invent a new one. The cost is that replies can sound curt.

The code is in [`src/core/policy/parts.ts`](src/core/policy/parts.ts) and [`src/core/policy/checker.ts`](src/core/policy/checker.ts).

## How well it works

A separate AI agent that hadn't seen the code wrote 60 new conversations with expected answers. Half were open to study while improving the app. The other half were sealed and scored only twice, before and after a two-hour improvement run.

| | Before | After |
| --- | --- | --- |
| **Sealed: handled correctly** | 10 of 30 | **11 of 30** |
| Open: handled correctly | 14 of 30 | 21 of 30 |
| Unsafe messages sent, both sets | 0 | 0 |
| Urgent messages missed, sealed | 4 | 3 |
| Urgent messages missed, open | 2 | 0 |

**The sealed score is the real one.** The open set improved by seven and the sealed set by one, so most of the gain came from fitting conversations that had already been seen. More keyword rules won't fix that. The next step is testing a real model.

Most misses are ordinary questions asked in unexpected words. The app holds those for the student instead of answering, which is safe but not useful yet.

The app also passes its own 120 scripted conversations. Those were written alongside the stand-in, so they show that the limits hold, not that it understands people.

## Known limits

- An urgent message can still fail to wake the student. Three of the sealed ones did.
- It once answered the wrong question: asked about a "Buddy Programme", it sent the student's degree programme.
- It is confusing at first. An AI reviewer playing a first-time visitor finished none of its three tasks cleanly.
- There is no sign-in, and no real email account is connected.
- The visa page is a checklist with reminders. It doesn't check live appointments and isn't legal advice.
- The Android app has only been run on an emulator. There is no iPhone app.

[`LOOP-REPORT.md`](LOOP-REPORT.md) has the full results, including what was tried and removed.

## Run it

You need Node.js 22 or newer.

```sh
npm ci
npm run dev
```

Open [localhost:3000/demo](http://localhost:3000/demo) to watch a night play out, or [localhost:3000](http://localhost:3000) to use the app. No key is needed.

```sh
npm run test:unit     # 643 unit tests
npm run verify        # every check, including browser and accessibility tests
npm run phone:build   # the version that needs no server, in phone/dist
```

A connection to Claude is written but has never been run against the real model. [`env.example`](env.example) lists its settings.

**Hosting:** `vercel.json` publishes the version that needs no server. It runs entirely in the visitor's browser, database included, so each visitor gets their own example night. The server version keeps its database in a local folder, so it won't run on hosts with a read-only disk, such as Vercel.

## Where things are

| Folder | What's in it |
| --- | --- |
| `src/core` | Time zones, limits and the safety checks, with no AI in them |
| `src/adapters/model` | The scripted stand-in and the Claude connection |
| `src/server` | The overnight engine, shared links and simulated inboxes |
| `playbooks` | The eight situations, as data |
| `testset`, `tests` | Test conversations and automated tests |
| `phone`, `android` | The no-server version and the Android app |
| `design` | The original screens and illustrations |

Built with Next.js, React, TypeScript, PGlite, Vitest and Playwright.

## How it was made

The idea, scope and product decisions are by [Prathamesh Adarkar](https://prathameshadarkar.com). The code was written with Claude Code from [`BRIEF.md`](BRIEF.md), in an overnight build followed by the improvement run above.
