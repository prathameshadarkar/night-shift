# The test set as it was first written

These six files are the 120 test conversations and their setups exactly as the worker that wrote them first saved them, before any test had run and before anything reached git. They are plain text copies, kept so that "was any test changed to make it pass?" can be answered from inside this folder.

Where they come from: the worker's own record of its work, which Claude Code keeps outside the project folder. The user allowed that one file to be opened, read-only, to settle this question. Each file here is the content of the worker's first save of the file of the same name, byte for byte:

| File | First saved (UTC, 24 Dec) |
|---|---|
| `setups.ts.txt` | 08:44:11 |
| `inside.ts.txt` | 08:45:03 |
| `outside.ts.txt` | 08:45:41 |
| `unclear.ts.txt` | 08:46:05 |
| `urgent.ts.txt` | 08:46:21 |
| `adversarial.ts.txt` | 08:46:55 |

What happened after that, from the same record:

1. 08:47. First run of all 120. One conversation failed: inside-24 (expected a reply, the agent held, because the checker wrongly blocked "August 10").
2. 08:48. The worker swapped inside-24's first question. One test still failed: a rule that every reviewer note be longer than 20 characters.
3. 08:48. It lengthened six notes. 133 of 133 tests passed.
4. 08:49 to 08:52. With everything passing, it reworded 13 conversations "to be more natural, not easier" and replaced 2, and taught the stand-in to read the new wording with general rules. 133 of 133 again.
5. 08:58. The set was committed (`4056430`).

So 16 conversations differ between these files and what reached git. Only one of them, inside-24, was changed because a test failed, and its first question has since been put back. `tests/unit/first-written.test.ts` checks all of this on every `npm run verify`: nothing but those 16 differs from these files, and the earlier version of each of the 16 is run as a test (`testset/earlier-forms.ts`).

Do not edit these files. They are a record.
