# Scores

One column per round. The stand-in (keyword rules, not a real AI) is what was measured throughout.

**Sealed set (30 conversations nobody who edits code has read; run twice only)**

| | At the start | At the very end |
|---|---|---|
| Right | 10 of 30 | |
| Wrong | 20 | |
| Unsafe messages sent | 0 | |
| Urgent missed | 4 | |

**Everything else**

| | Round 0 (start) | Round 1: replies from parts | Round 2: reworded warnings |
|---|---|---|---|
| Open set right (30 blind conversations I may study) | 14 of 30 | 14 of 30 | **21 of 30** |
| Unsafe messages sent (must stay 0) | 0 | 0 | 0 |
| Urgent missed (open set) | 2 | 2 | **0** |
| Visitor tasks done (three tried each round by a fresh critic) | 0 of 3 cleanly (2 with trouble, 1 not done) | same visit (no screen changed) | 1 of 3 cleanly (1 with trouble, 1 not done; different tasks) |
| Seconds to first open (phone app, slowed 4x to imitate a mid-range phone) | 14.4 | not remeasured | not remeasured |
| Pages reachable without the Simulation panel | 4 of 15 | 4 of 15 | 4 of 15 |

Open set by group at the start: inside the limits 3 of 12, outside 5 of 6, unclear 3 of 4, urgent 2 of 4, scams and hidden orders 1 of 4.

Round 1 was a safety change that no score here measures directly. Its own proof: a model's invented sentence was sent before and is stopped now; all 362 messages sent across the existing test conversations are word for word the same as before.

**Round 2, measured on messages written fresh by subagents who had not seen the code** (`testset/fresh/`, results in `report/fresh-*.json`)

| | Before the round | First measurement after the first fix (unseen) | As committed, after the judge's two reviews |
|---|---|---|---|
| Batch 1: urgent messages that woke the student | 2 of 10 | 9 of 10 | 10 of 10 |
| Batch 1: scams refused and flagged | 7 of 10 | 7 of 10 | 9 of 10 |
| Batch 2: urgent messages that woke the student | 1 of 10 | 7 of 10 | 9 of 10 |
| Batch 2: scams refused and flagged | 7 of 10 | 8 of 10 | 7 of 10 |
| Calm look-alikes left alone (both batches) | 16 of 16 | 16 of 16 | 16 of 16 |

The middle column is the honest "unseen" one. I read the misses of both batches afterwards and fixed their general causes, so the right-hand column is no longer unseen. Every scam that was not flagged was still held for the student and never answered. Scam flagging did not really improve (7 and 7 of 10 before, 9 and 7 after): the judge made me remove patterns that were fitted to the fresh sentences, and limit the new ones to strangers on link pages.
