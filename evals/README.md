# Exams for the agents

They answer one question before you change the guidance or a reviewer: do agents do better with it?
Run them by hand before a large cut or rewrite, in a cloud session. Never in CI: they cost real tokens
and hours.

Agents in an exam may not commit, push or ask, so no exam tests hooks, shipping or pictures first. For
those, try the prompts in [`scenarios.md`](scenarios.md).

| Exam                            | An agent gets                                               | Score                                               |
| ------------------------------- | ----------------------------------------------------------- | --------------------------------------------------- |
| [`fix-a-bug`](fix-a-bug/)       | The code just before a real fix, and the symptom            | The fix's own tests pass, then tokens for each pass |
| [`find-a-bug`](find-a-bug/)     | A "simplify" commit that quietly takes a real fix back out  | The known bug found, and the number of false claims |
| [`find-a-fault`](find-a-fault/) | An app with 3 planted faults, seen only through screenshots | Planted faults reported, and false claims           |

The first two use [`fix-a-bug/cases.json`](fix-a-bug/cases.json).

## Run

```bash
node evals/fix-a-bug/run.mjs check                          # once: are the cases sound?
node evals/fix-a-bug/run.mjs run --arm none --tries 3       # no guidance
node evals/fix-a-bug/run.mjs run --arm origin/main --tries 3
node evals/fix-a-bug/run.mjs run --arm my-branch --tries 3
node evals/fix-a-bug/run.mjs report

node evals/find-a-bug/run.mjs run --reviewer labs-review
node evals/find-a-bug/run.mjs report

node evals/find-a-fault/run.mjs run --minutes 5 --person phone --app count
node evals/find-a-fault/run.mjs report

node evals/scenarios-run/run.mjs run --ref origin/main,my-branch G1 G5   # the standing rules, scenarios.md
```

Linux, as root, with `claude` signed in. Results stay in `/var/tmp/labs-exam`.

## Rules

- Change one thing at a time. Three tries a case. Stop after three changes that gain nothing.
- Take the shorter text on a tie. A gap under about 10 points is noise.
- Score the `heldBack` cases once, at the end (`--held-back`). Never tune against them.
- A run counts as void if the agent looked for the project online: the answers are public. Each agent
  runs where this repo, other runs and saved sessions do not exist.
- Drop a case whose test rejects a fix that is plainly right.

## Find a fault

It tests the brief in [`labs-fresh-player`](../.agents/skills/labs-fresh-player/SKILL.md): do blind
testers notice what is wrong? The brief and the three people come from the skill as it is in this
checkout, so change the skill, then run again. Compare changes on the same `--seed`: it picks the
same faults.

- `--minutes 5` or `15` on the app's clock, `--person phone`, `curious` or `expert`, `--app`
  (all three if left out), `--tries`, `--jobs` (each needs a browser).
- Each fault in [`faults.json`](find-a-fault/faults.json) swaps text the dev server sends. `phone` is
  `true` (phone only), `false` (desktop only) or `"both"`. A fault whose text is gone from the app
  stops the run. Look at a before and an after picture of every fault you add.
- The player runs outside the sandbox. The tester has only a small file that sends it commands.
- A run is void if the tester fetched anything by address, or had notes about the app.

## Results

### 2026-12-30: today's guidance against a version half as long

`AGENTS.md` went from 23,304 to 9,119 characters, and 51 rules became 17. Opus 5.6 was the agent.

| Fix a bug, one try each             | No guidance | Before   | Half as long |
| ----------------------------------- | ----------- | -------- | ------------ |
| 20 working cases fixed              | 12 of 12    | 19       | 20           |
| 8 held-back cases fixed             |             | 8        | 8            |
| Tokens a case, working              | 523k        | 753k     | 611k         |
| Tokens a case, held back            |             | 639k     | 518k         |
| A rule opened before the first edit | 0 of 12     | 2 of 41  | 20 of 20     |
| App guide opened before             | 1 of 12     | 26 of 47 | 67 of 91     |
| Shared guide opened before          | 0 of 8      | 2 of 26  | 35 of 61     |

- **Path rules did not load.** The agents read and edited through the shell, where a rule scoped to a path
  never arrives. So `AGENTS.md` now names each rule and when to open it. Without that step the shorter
  text got a rule opened in 9 of 32 runs; with it, in 20 of 20.
- Agents fix nearly every case with or without guidance, so this exam cannot show that guidance helps.
  It can show that a cut broke something, or that it saves tokens. "No guidance" ran on 12 cases only,
  so do not compare its tokens with the other two columns; on the same 12, guidance cost 1.7 times as many.
- The noise: the old guidance, scored twice on 12 cases, differed by 5%.
- How each number was measured: "fixed" and "tokens" take the first try of each case, and tokens are the
  average for a case. `report` counts every run instead, for each version, so its averages differ. Its
  `firstRequest` is the input and cached tokens of an agent's first message: 42,394 before, 29,691 after,
  so agents start with about 12,700 fewer. 20,483 of either is the tool itself.
- The guide rows add up `appGuide` and `sharedGuide` in `report`: `d97f36f1` and `main-1230` for "Before",
  `slim-1` to `slim-5` for "Half as long". A pattern finds edits and opened guides in the agent's
  commands, so take them as close, not exact. `openedRule` counts runs that opened a rule before an edit.
- Limits: one try a case, `docs/` stayed at the old commit, and the network was open.
- "Half as long" is the last version, `slim-5`, except held back: those ran once, on `slim-3`, before the rules
  were named. `slim-3` fixed 19 of the 20: it missed `a73b57b8`, then passed it twice.
- The guide rows count apps edited, not runs, with repeats and drafts included.
- `d697fd70` left the set: its test rejects a sound fix over one millisecond.

| Find a bug, 20 cases               | Found | False claims | List price |
| ---------------------------------- | ----- | ------------ | ---------- |
| "Review that commit", one line     | 18    | 0            | $7.17      |
| `labs-review-code`                 | 19    | 0            | $8.75      |
| `labs-review-product`              | 18    | 1            | $8.86      |
| `labs-review-guidance`             | 17    | 0            | $11.19     |
| The three together                 | 19    | 1            | $28.80     |
| `labs-review`, which replaces them | 19    | 1            | $10.37     |

All of them missed `8df43d9f`, a product rule that is not written in the code. The exam does not measure
taste, copy or repo conventions.

| Find a planted fault, blind tester | Sessions | Found    | False claims |
| ---------------------------------- | -------- | -------- | ------------ |
| 5 minutes                          | 7        | 20 of 21 | 0            |
| 15 minutes                         | 6        | 17 of 18 | 0            |

Testers told to play for 15 minutes mostly stopped within five. Each also made about 28 other
complaints that nobody checked one by one, so expect some false ones among them.
