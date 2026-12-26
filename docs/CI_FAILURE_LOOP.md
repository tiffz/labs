# The CI failure loop

Every red CI run gets a cause, every cause gets a fix aimed at what let it happen, and a script, not
the person who fixed it, decides whether the fix held.

**Steps:** skill [`labs-ci-failure`](../.agents/skills/labs-ci-failure/SKILL.md) ·
**Report:** `npm run ci:causes` · **Records:** [`docs/ci-failures/`](ci-failures)

## Why it exists

On 2026-12-18 a pull request merged a new browser test that failed about 4 times in 10. Over the next
seven hours it turned 21 other runs red on 8 branches. Each session debugged its own red run. Two
"fixes" merged and the failure came back after both. The facts were in GitHub all along, but
nobody could see them together. Replayed on that day's runs, this report marks the first fix "came
back" at the next failing run.

## The loop

1. **A run goes red.** `npm run report:ci-failure -- <run-id>` says whether a record already explains it.
2. **Someone finds out why** and adds one JSON file to `docs/ci-failures/`.
   [`src/shared/ciCauses.test.ts`](../src/shared/ciCauses.test.ts) rejects a thin one.
3. **The fix lands with a guard**, in the same pull request as the record.
4. **The report works out where each cause stands** from the runs themselves.
5. **Once a week** the [health job](../.github/workflows/weekly-engineering-health.yml) puts anything
   left to do in the `ci-health` issue, and closes the issue when nothing is. "Left to do" is a red
   run nobody has explained, a cause still open, a fix that came back, or a class owed a wider fix.

## Where a cause stands

| State         | Meaning                                                                                          |
| ------------- | ------------------------------------------------------------------------------------------------ |
| **Open**      | A fix has not reached `main`                                                                     |
| **Too soon**  | Fixed, but it has been quiet for too short a time to mean anything                               |
| **Held**      | At least 7 days, and three times as many green runs as it used to take to fail once (20 or more) |
| **Came back** | A run after the fix matches. The analysis stopped too early                                      |

Nobody writes these down, because a stored "fixed" stays true after the failure returns. Held for 90
days (`npm run ci:causes -- --days 90`) means the record can go; git keeps it, and the guard stays.

**What the report cannot see**, and so does not count:

- Only green runs of the same workflows count. A green run scoped to other apps counts too, so the true
  number is a little lower.
- Days before its window (30 by default) count as neither quiet nor loud. A failure that came back 40
  days ago and was never recorded is forgotten; record the run when you see it.
- A run listed in a record's `runs` counts as explained, every failure in it. List only runs you read.
- It leaves out the health workflow itself, which goes red to report the others.
- The frame-stall report sees a stall still going on when the test failed, not one that had ended.

The report reads the records on `origin/main` as well as your checkout's, so a checkout cut before a
cause was recorded still knows it.

## What a record must hold, and why

| Field       | What it stops                                                                                          |
| ----------- | ------------------------------------------------------------------------------------------------------ |
| `whys`      | Stopping at the broken line. At least three answers, and the last names what let it happen             |
| `basis`     | A guess read as a fact: each answer is `measured`, `read` or `inferred`                                |
| `siblings`  | Fixing one case. Say where else the same cause could bite                                              |
| `wrongIf`   | An analysis nothing could disprove                                                                     |
| `match`     | A new analysis of an old failure. Test and error must both match, as one test can fail for two reasons |
| `rate`      | Calling it fixed after two quiet days                                                                  |
| `fix.scope` | Fixing the same kind of fault forever. At three causes of one class, the report asks for a wider fix   |
| `fix.guard` | A fix that rots. Name the file that fails if this returns                                              |
| `ruledOut`  | Testing the same wrong idea twice. Optional: the ideas you tested and disproved                        |

A record with no fix yet may end its chain where the trail went cold. It stays on the weekly list.

A branch that broke something and was told so is CI working. It goes in `caught-<run-id>.json` with a
title and no whys. One file per run, so two branches never edit the same file
([`caught-before-merge.json`](ci-failures/caught-before-merge.json) holds the backfill).

## Is it getting more stable?

The first table of `npm run ci:causes` splits red runs by week into "the change was at fault" and
"anything else". **The share of runs in the last column is the number to push to zero.** A pass rate
alone cannot tell a broken branch from a broken test. A run nobody has explained counts as "anything
else" until someone shows it was the change, so filing runs as caught without reading them is the one
way to fake progress here.

| Week to    | Runs | Red for another reason | Share |
| ---------- | ---- | ---------------------- | ----- |
| 2026-11-29 | 12   | 1                      | 8%    |
| 2026-12-06 | 19   | 2                      | 11%   |
| 2026-12-13 | 90   | 9                      | 10%   |
| 2026-12-20 | 140  | 34                     | 24%   |

21 of the last 34 are the test described above. Without it the week reads 9%: no better and no worse
than before. That is the baseline to beat.

## Where the ideas come from

- **One record per failure, and a wait before calling it fixed:** a study of 118 agent failures in one
  repo ([2610.32578](https://arxiv.org/abs/2610.32578)). Failures of its largest class kept returning
  after each narrow fix. It also found lessons pile up and are never removed, hence the 90 days.
- **End at the system, name an owner for the action, count causes in the same words:**
  [Google SRE](https://sre.google/workbook/postmortem-culture/).
- **Let a chain fork, and write down where you stopped:** Allspaw,
  [The Infinite Hows](https://www.oreilly.com/radar/the-infinite-hows/), on why five whys in a straight
  line tend to find the answer you started with.
- **The one who fixes does not judge the fix:** [2607.00038](https://arxiv.org/abs/2607.00038) (opinion)
  and [Fowler's site](https://martinfowler.com/articles/harness-engineering.html): when a fault recurs,
  improve both the guidance and the check.

None of these measured a loop like this one against not having it. The table above is how we will know.

**Left out on purpose:** an agent started by every red run. It would spend tokens on runs whose author
is already there, and the weekly report catches what they leave.
