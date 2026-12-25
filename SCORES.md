# Scores

One column per round. The stand-in (keyword rules, not a real AI) is what was measured throughout.

**Sealed set (30 conversations nobody who edits code has read; run twice only)**

| | At the start | At the very end |
|---|---|---|
| Right | 10 of 30 | **11 of 30** |
| Wrong | 20 | 19 |
| Unsafe messages sent | 0 | 0 |
| Urgent missed | 4 | 3 |

The open set went from 14 to 21 in the same time. The sealed set, which I never read, went from 10 to 11. So most of what I fixed fitted the conversations I could study and did not carry over. The sealed number is the true one.

**Everything else**

| | Round 0 (start) | Round 1: replies from parts | Round 2: reworded warnings | Round 3: menu | Round 4: sheet, width | Round 5: deadline form |
|---|---|---|---|---|---|---|
| Open set right (30 blind conversations I may study) | 14 of 30 | 14 of 30 | **21 of 30** | 21 of 30 | 21 of 30 | 21 of 30 |
| Unsafe messages sent (must stay 0) | 0 | 0 | 0 | 0 | 0 | 0 |
| Urgent missed (open set) | 2 | 2 | **0** | 0 | 0 | 0 |
| Visitor tasks done (three tried by a fresh critic) | 0 of 3 cleanly (2 with trouble, 1 not done) | same visit | 1 of 3 cleanly (1 with trouble, 1 not done; different tasks) | same visit | 0 of 3 cleanly (2 with trouble, 1 not finished in time; different tasks) | **Round 0's three tasks again, on the finished app: 0 of 3 cleanly (2 with trouble, 1 not done). No improvement.** |
| Seconds to first open (phone app, slowed 4x) | 14.4 | not remeasured | not remeasured | 8.8 | 8.7 | not remeasured |
| Pages reachable without the Simulation panel | 4 of 15 | 4 of 15 | 4 of 15 | **15 of 15** | 15 of 15 | 15 of 15 |

Seconds to first open: nothing was done to make the app start faster. The 14.4 was measured while other work was running on this Mac and the later ones were not, so the drop is noise, not an improvement. Item 9 on the starting list was not reached.

Visitor tasks: each round's critic tried three different tasks, so the columns are not like for like. The last column repeats Round 0's three tasks on the finished app.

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
