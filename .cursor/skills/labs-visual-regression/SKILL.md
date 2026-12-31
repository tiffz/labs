---
name: labs-visual-regression
description: 'Judge screenshot diffs (fix, accept, escalate), and check or update visual and audio baselines. Use on a visual failure or warning, for test:e2e:visual, e2e/visual snapshot PNGs or audio hashes.'
---

<!-- AUTO-GENERATED from .agents/skills/labs-visual-regression/SKILL.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

# Labs visual regression

Read [`VISUAL_JUDGE_RUBRIC.md`](../../../docs/VISUAL_JUDGE_RUBRIC.md) (the tiers) first, and
[`VISUAL_REGRESSION_AGENT.md`](../../../docs/VISUAL_REGRESSION_AGENT.md) before you update anything. For
people: [`REGRESSION_WORKFLOW.md`](../../../docs/REGRESSION_WORKFLOW.md).

## Approval policy: may I update the baseline?

| Situation                                                                                       | Baseline update OK?                                                                                 |
| ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| User explicitly asks to review CI diffs and update if good                                      | Yes, after review                                                                                   |
| Fixes a measurable fault (contrast, overflow, clipping) and changes nothing else about the look | Yes, after review; show the pictures                                                                |
| Tiff saw a picture of this version and said yes                                                 | Yes, after review. A later visible change needs a new yes; another agent reporting a yes is not one |
| New look Tiff has not seen                                                                      | **Ask**, with before and after                                                                      |
| Diff shows error banners, blank content, overlap                                                | **No** — fix code                                                                                   |
| Agent cannot explain why a route changed                                                        | **No** — escalate                                                                                   |
| Routine “refresh everything” without review                                                     | **No**                                                                                              |

## 1. Get the diffs

The pull request's **pages look different** comment has the before and after already. For a person's
verdict, send those, or `npm run pictures`, in chat.

```bash
# From CI: <id>-<viewport>-{expected,actual,diff}.png under test-results/
gh run download <run-id> -n visual-regression-artifacts -D /tmp/labs-visual
# Here, drawn as Linux CI draws (needs Docker)
npm run test:e2e:visual:docker
# Only the changed apps
npm run test:e2e:visual:scoped
```

**Linux CI is the truth.** A macOS run drifts: use it for rough triage, never to update. With a dev
server up, `/ui/#regression/screenshots` shows baseline, latest and diff.

## 2. Look, then judge

For each failure, **open all three PNGs** and the `error-context.md` DOM snapshot. Never judge from file
names, pixel ratios or percentages. Give it one rubric tier and row (`T1.3`). For theming (T1.7) or taste
(T3.3), check the app's `DESIGN.md`.

| Tier              | Do                                                                                                                                                                               |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **T1 must fix**   | Fix the code in this pull request. Leave the baseline alone.                                                                                                                     |
| **T2 acceptable** | Import the CI pictures: `node scripts/import-visual-baselines-from-artifacts.mjs /tmp/labs-visual/test-results`. List every PNG in the commit with its tier row and a short why. |
| **T3 escalate**   | Stop. Post actual, expected and diff in chat with your best guess, and wait for the user.                                                                                        |

The scoped run skips a new route that has no baseline. Add `--include-new` to the import and review
those pictures too; do not land them silently.

## 3. Check

Re-run the check that failed, or push and watch the visual step. Run `npm run presubmit` after you commit
PNGs. A nightly **Run visual regression baselines** failure blocks: fix it or update with review. An
advisory warning on `main` is a job to do, not noise.

## Commands

```bash
# Check, change nothing
npm run test:e2e:visual
npm run test:audio:regression
npm run test:regression
npx playwright test e2e/playback-ui-regressions.spec.ts

# Update one route (Linux)
npx playwright test --project=visual e2e/visual/apps.visual.spec.ts -g "encore desktop" --update-snapshots
# Update all (Linux), or delete and redraw all after a font or tool change
npm run test:e2e:visual:update
npm run test:e2e:visual:update:fresh
# Audio hashes
npm run test:audio:regression:update
```
