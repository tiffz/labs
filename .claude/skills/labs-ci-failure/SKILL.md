---
name: labs-ci-failure
description: Finds out why a CI run failed, down to what let it happen, and records the cause so the weekly report can tell whether the fix held. Use when `npm run report:ci-failure` says nobody has explained a failure, when a fixed failure came back, or when `npm run ci:causes` lists something to do.
---

<!-- AUTO-GENERATED from .agents/skills/labs-ci-failure/SKILL.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

# Labs CI failure

Ends with a record in `docs/ci-failures/` and, when you can fix it, a fix with a guard. What the
fields mean and why they exist: [`docs/CI_FAILURE_LOOP.md`](../../../docs/CI_FAILURE_LOOP.md).

## Workflow

1. **Is it known?** `git fetch origin main`, then `npm run report:ci-failure -- <run-id>`. It reads the
   records on `origin/main` as well as yours. Also check open PRs that touch `docs/ci-failures/`.
   - A record matches: check the error is the same. If its fix has landed, the failure came back and
     the last analysis stopped too early. Extend that record; do not start a second one.
   - A visual step: skill `labs-visual-judge` decides first. A diff the branch meant to make was caught.
   - The branch broke something and CI said so: add `docs/ci-failures/caught-<run-id>.json` with
     `title`, `"kind": "caught"` and `runs` (one file per run, so parallel branches do not collide),
     and fix the branch. Stop here. A browser test that fails once and passes on the same code was
     not caught; go on.
2. **Start the record.** `npm run ci:causes -- --new <run-id>` lists the runs that failed the same way.
   Read each one's error and drop any that differ: a run in `runs` counts as explained whatever its
   error. Name the file after the cause, not the test.
3. **Look before you explain.** Browser failures leave a trace: list them with
   `gh api repos/{owner}/{repo}/actions/runs/<run-id>/artifacts`, then `gh run download <run-id> -n <name>`.
   Read the page snapshot, the timings and the order of the tests. The error is what the test believed.
   Other failures have only the job log.
4. **Ask why until you reach the system.** Each answer explains the one above it and says whether you
   measured it, read it or inferred it. Two answers to one "why" make two chains. A person is never
   the last answer: ask what let the mistake through.
5. **Check you are not fitting one case.**
   - Would the fix have stopped the last three failures of this kind? If only this one, go up a step.
   - Search for the same pattern elsewhere and write it in `siblings`: `search` is what you looked for and
     where; `found` lists each place with `"fixed": true` or an `issue`. "Not checked" is refused.
   - Write in `wrongIf` what you would see if you were wrong.
6. **Fix the highest step you can reach**, not only the test. Break it on purpose and watch the guard
   fail, then watch it pass. Record and fix go in one PR, with `"prs": ["this"]` in a new record. If the
   cause is not this branch's change, cut a new branch from `origin/main` for it.
7. **Check the record.** `npx vitest run src/shared/ciCauses.test.ts`.

## How to stop

| You have                                                               | Do                                                                                                                        |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| A cause and a fix                                                      | Merge them together. The weekly report decides if it held; you do not                                                     |
| A test failing on branches that share no change, fix not on `main` yet | Quarantine it today ([`FLAKY_TESTS.md`](../../../docs/FLAKY_TESTS.md#quarantine-policy)) and say so in `fix.change`       |
| A cause, and a fix you cannot make                                     | Leave `prs` empty and write in `change` what has to happen. It stays listed as open; tell the user                        |
| Two theories tested and both wrong                                     | List them in `ruledOut`, end the chain where the trail went cold (`basis: inferred`), leave `prs` empty and tell the user |
| A record that came back, extended                                      | `"this"` means only the PR that first added the file: put your PR's number in `fix.prs`                                   |
| `ci:causes` says a class is owed a wider fix                           | One fix for the whole class, on any record of it, with `fix.scope: "class"`. The item clears when that PR merges          |

For a fault in our code or tests, never rerun until green, add a retry, or widen a limit. A fault at a
service we do not run is the one exception: the check may look twice at that fault, once.

## Output

Tell the user the cause in one sentence, how you know it, what changed, and what is still unproven.
