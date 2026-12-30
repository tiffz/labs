# Exams for the agents

They answer one question before you change the guidance or a reviewer: do agents do better with it?
Run them by hand when `AGENTS.md`, a rule, a skill or a reviewer changes. Never in CI: they cost
real tokens and hours.

| Exam                        | An agent gets                                              | Score                                               |
| --------------------------- | ---------------------------------------------------------- | --------------------------------------------------- |
| [`fix-a-bug`](fix-a-bug/)   | The code just before a real fix, and the symptom           | The fix's own tests pass, then tokens for each pass |
| [`find-a-bug`](find-a-bug/) | A "simplify" commit that quietly takes a real fix back out | The known bug found, and the number of false claims |

Both use [`fix-a-bug/cases.json`](fix-a-bug/cases.json).

## Run

```bash
node evals/fix-a-bug/run.mjs check                          # once: are the cases sound?
node evals/fix-a-bug/run.mjs run --arm none --tries 3       # no guidance
node evals/fix-a-bug/run.mjs run --arm origin/main --tries 3
node evals/fix-a-bug/run.mjs run --arm my-branch --tries 3
node evals/fix-a-bug/run.mjs report

node evals/find-a-bug/run.mjs run --reviewer labs-review-code
node evals/find-a-bug/run.mjs report
```

Linux, as root, with `claude` signed in. Results stay in `/var/tmp/labs-exam`.

## Rules

- Change one thing at a time. Three tries a case. Stop after three changes that gain nothing.
- Take the shorter text on a tie. A gap under about 10 points is noise.
- Score the `heldBack` cases once, at the end (`--held-back`). Never tune against them.
- A run counts as void if the agent looked for the project online: the answers are public. Each agent
  runs where this repo, other runs and saved sessions do not exist.
- Drop a case whose test rejects a fix that is plainly right.

## Results

### 2026-12-30: today's guidance against a version half as long

`AGENTS.md` went from 23,304 to 8,572 characters, and 51 rules became 17. Opus 5.6 was the agent.

| Fix a bug, one try each    | No guidance | Before   | Half as long |
| -------------------------- | ----------- | -------- | ------------ |
| 20 working cases fixed     | 12 of 12    | 19       | 19           |
| 8 held-back cases fixed    |             | 8        | 8            |
| Tokens a case, working     | 523k        | 753k     | 641k         |
| Tokens a case, held back   |             | 639k     | 518k         |
| App guide read before edit | 1 of 12     | 26 of 47 | 47 of 63     |
| Shared guide read before   | 0 of 8      | 2 of 26  | 22 of 42     |

- Agents fix nearly every case with or without guidance, so this exam cannot show that guidance helps.
  It can show that a cut broke something, or that it saves tokens. "No guidance" ran on 12 cases only,
  so do not compare its tokens with the other two columns; on the same 12, guidance cost 1.7 times as many.
- The noise: the old guidance, scored twice on 12 cases, differed by 5%.
- One miss each. The new one missed `a73b57b8`, then passed it twice.
- The guide rows count apps edited, over every run of each version, repeats and drafts included.
- `d697fd70` left the set: its test rejects a sound fix over one millisecond.

| Find a bug, 20 cases           | Found | False claims | List price |
| ------------------------------ | ----- | ------------ | ---------- |
| "Review that commit", one line | 18    | 0            | $7.17      |
| `labs-review-code`             | 19    | 0            | $8.75      |
| `labs-review-product`          | 18    | 1            | $8.86      |
| `labs-review-guidance`         | 17    | 0            | $11.19     |
| The three together             | 19    | 1            | $28.80     |

All of them missed `8df43d9f`, a product rule that is not written in the code. The exam does not measure
taste, copy or repo conventions.
