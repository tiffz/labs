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
