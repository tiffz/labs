# The nightly quality agent

Every night an agent measures the live apps, fixes the worst problem it is allowed to touch, and
merges the fix if the numbers prove it. Nobody reviews the change first, so the rules it must keep
are code.

- **Steps:** skill [`labs-nightly-quality`](../.agents/skills/labs-nightly-quality/SKILL.md).
- **Tools:** [`scripts/nightly.mjs`](../scripts/nightly.mjs) (`npm run nightly -- next`).
- **Tests:** [`nightlyAgent.test.ts`](../src/shared/nightlyAgent.test.ts).
- **Log and off switch:** the GitHub issue labelled `nightly-agent`. **Close it and the agent stops
  before its next step.** Reopen it to start again. The schedule itself is a task in the Claude app on
  the owner's Mac, so it runs only while that Mac is awake with the app open.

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

## What it may not do

[`limits.mjs`](../scripts/nightly/limits.mjs) refuses a branch that:

- touches code for saving, syncing, deleting or signing in, by the file's name, by what it imports,
  or by the lines that changed;
- leaves the app code: no workflows, scripts, dependencies, build settings, agent rules or reference
  screenshots;
- raises a baseline, deletes or thins out a test, or quiets a check;
- changes more than 400 lines or 15 files.

CI runs **`main`'s copy** of that file on every `nightly/` branch, so a branch cannot loosen its own
limits.

## What it takes to merge

`npm run nightly -- merge` refuses unless all of these hold:

- the four required checks passed on exactly this code, and `main` is green;
- the target improved by at least 10%, and its slowest load after beats its fastest load before, over
  five loads a side (two loads of one build differ by up to 5%);
- no page of any app the change can reach got slower, heavier or jumpier, or throws a new error;
- the "before" numbers come from `main`'s code and the "after" numbers from this branch's.

After the deploy it measures the live site again and compares it with the live numbers from before the
merge. Worse means an undo, and the limits accept only an exact one.

## What it cannot see

- **Taste.** It logs a fix that changes the look as `needs-person`.
- **Bugs in use.** It loads pages; it does not play a song. The browser tests cover that before a
  merge, and [`live-site.yml`](../.github/workflows/live-site.yml) and the crash reports after.
- **Muscle Memory's speed.** It streams 3D models, so the page load gate leaves it out too.
