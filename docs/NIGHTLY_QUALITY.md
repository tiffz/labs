# The nightly quality agent

Every night an agent measures the live apps, fixes the worst problem it is allowed to touch, and
merges the fix if the numbers prove it. Nobody reviews the change first, so the rules it must keep
are code.

- **Steps:** skill [`labs-nightly-quality`](../.agents/skills/labs-nightly-quality/SKILL.md).
- **Tools:** [`scripts/nightly.mjs`](../scripts/nightly.mjs) (`npm run nightly -- next`).
- **Tests:** [`nightlyAgent.test.ts`](../src/shared/nightlyAgent.test.ts).
- **Log and off switch:** the GitHub issue labelled `nightly-agent` (**close it and the agent stops before its next step**; reopen to start again), plus `docs/agent-loops.json` (`on: false`, `maxWeeklyUsagePercent` via `--usage`, stop-state limits, and the `agent-loops` master switch when present). The schedule itself is a task in the Claude app on the owner's Mac, so it runs only while that Mac is awake with the app open.

## What it looks at

| Measure                      | From                                                                                     | A problem when |
| ---------------------------- | ---------------------------------------------------------------------------------------- | -------------- |
| Time to main content         | The live site on a slow phone (slow 4G, a quarter of this processor)                     | over 2.5 s     |
| Layout shift                 | Same load                                                                                | over 0.05      |
| Download                     | Same load                                                                                | over 1000 KB   |
| Errors, or a page that fails | Same load                                                                                | any            |
| Accessibility faults         | [`phoneFloorBaseline.json`](../e2e/smoke/phoneFloorBaseline.json), which CI keeps honest | any            |

Worst first, weighted by [app tier](APP_QUALITY_TIERS.md). It skips an app another branch or checkout
is changing, a problem it failed at twice, and everything in
[`nightly-quality.json`](nightly-quality.json).

## Failed audits

Before it measures, it looks for a failed audit: an open `nightly-audit`, `ci-health` or
`security-audit` issue, or a red last run of the workflows behind them. The steps are in the task's own
instructions in the Claude app. These fixes have no before and after numbers, so it never merges one:
it opens a pull request, or logs the cause when the fix is outside its limits, as `needs-person`.

## What it may not do

[`limits.mjs`](../scripts/nightly/limits.mjs) refuses a branch that:

- touches a file that saves, syncs, deletes, edits or signs in: by its name, by what it imports, by
  anything it does on any line, or because saving code uses it, however far down. About two
  fifths of the app code stays open;
- leaves the app code: no workflows, scripts, dependencies, build settings, agent rules or reference
  screenshots;
- raises a baseline, deletes a test, changes what an existing one says, edits the phone check itself,
  or quiets a check;
- changes more than 400 lines or 15 files.

CI runs **`main`'s copy** of that file on every `nightly/` branch, so a branch cannot loosen its own
limits.

## What it takes to merge

`npm run nightly -- merge` refuses unless all of these hold:

- the four required checks passed on exactly this code, and `main` is green;
- the target improved by at least 10%, and its slowest load after beats its fastest load before, over
  five loads a side (two loads of one build differ by up to 5%);
- no page of any app the change can reach got slower, heavier or jumpier, shows half as much, or
  throws a new error;
- the fault was there before: a page that threw once in five loads proves nothing by not throwing;
- the "before" numbers come from `main`'s code, the "after" numbers from this branch's, and the live
  ones from the last hour.

A page that answers with an error, shows the error screen or paints nothing counts as failed, never
as fast.

It writes the merge in the log **before** merging, so a crash cannot hide one, and a line counts only
once GitHub says the pull request is merged. After the deploy it measures the live site again, once
the page it fixed has really changed, and compares it with the live numbers from before the merge.
Worse means an undo. The limits accept only an exact undo of a merge the log lists as the agent's.

## What it cannot see

- **Taste.** It logs a fix that changes the look as `needs-person`. The usual sign is a red
  `e2e (visual)` check: more than 1% of a reference screenshot changed, and it may not replace one. It
  leaves the pull request open, with the before and after in a comment. After a yes, cut a branch with another name from the agent's (the
  limits refuse a reference screenshot on a `nightly/` branch), import the picture from that run's
  `visual-regression-artifacts` (skill
  [`labs-visual-regression`](../.agents/skills/labs-visual-regression/SKILL.md)), and merge that.
  A `needs-person` entry holds its problem for good. Once a person has answered, close the agent's
  own pull request if it is still open, then edit that comment and change its outcome to `answered`.
  The agent may not do this itself.
- **Bugs in use.** It loads pages; it does not play a song. The browser tests cover that before a
  merge, and [`live-site.yml`](../.github/workflows/live-site.yml) and the crash reports after.
- **Muscle Memory's speed.** It streams 3D models, so the page load gate leaves it out too.
