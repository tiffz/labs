# CI path scoping (Labs)

Reduce agent/human wait time by running **narrower checks locally** and **scoped e2e in CI** when a PR only touches one app.

Full merge bar unchanged for cross-cutting changes: presubmit + full CI on `src/shared/**`, tooling, or multi-app diffs.

## Local (agents)

| Command                                     | When                                                                            |
| ------------------------------------------- | ------------------------------------------------------------------------------- |
| `npm run presubmit`                         | Before declaring done — build + scoped Vitest + scoped e2e                      |
| `npm run test:staged`                       | Husky pre-commit Vitest (staged files only); a full run counts for the push too |
| `npm run test:changed-apps`                 | Presubmit Vitest scope vs `main` (≤3 apps → app + guards)                       |
| `npm run verify:layout`                     | After layout/CSS on primary surfaces (mandatory in UX skill)                    |
| `npm run test:fast`                         | Full fast suite (~3 min); before merge when shared touched                      |
| `npm run presubmit:push`                    | Before **push** — presubmit + full e2e smoke                                    |
| `node scripts/run-scoped-e2e.mjs`           | Faster e2e when only one app changed                                            |
| `npm run report:ci-health`                  | Weekly CI success rate baseline                                                 |
| `npm run report:ci-minutes`                 | Runner minutes by workflow (last 7 days)                                        |
| `node scripts/diff-change-class.mjs --json` | Inspect presubmit scope (docs-only / e2e-only / default)                        |

### Presubmit diff classes

| Class       | Paths (only)                            | Skips                        |
| ----------- | --------------------------------------- | ---------------------------- |
| `docs-only` | `docs/**`, `*.md`, `.claude/**`         | build, Vitest, e2e           |
| `e2e-only`  | `e2e/**`, `playwright.config.ts` + docs | Vitest (`test:changed-apps`) |
| `default`   | everything else                         | —                            |

See [`scripts/presubmit.sh`](../scripts/presubmit.sh) and [`scripts/diff-change-class.mjs`](../scripts/diff-change-class.mjs).

## Time budgets

| Gate                       | Target   | Measured, December 2026                             |
| -------------------------- | -------- | --------------------------------------------------- |
| Pre-commit (`test:staged`) | ≤ 90s    | 87s for Cats and the guards on a busy machine       |
| Presubmit                  | none set | About 20 min for a cross-cutting change             |
| CI (scoped PR)             | ≤ 8 min  | 2.7 to 7.5 min in 6 of 8 runs; the others 10 and 13 |
| CI (cross-cutting)         | ≤ 12 min | 7.8 to 12.3 min in 48 of 50 runs; median 10.2       |
| Nightly                    | ≤ 25 min | 15 to 23 min                                        |

Presubmit runs checks in dependency stages with intra-stage parallelism
(`scripts/presubmit-parallel.mjs`); scoped e2e runs alone so interaction-latency
budgets aren't skewed by concurrent CPU load. Soak-class specs (`@soak` in the
title: heap soaks, giant-asset loads) are excluded from PR-CI full smoke and run
nightly (`npm run test:e2e:soak`) plus in their own app's scoped e2e. The full
visual matrix runs, blocking, in CI full mode and nightly.

### The e2e job runs in parallel legs

CI's `e2e` work runs as parallel jobs: `e2e (smoke-1)`, `e2e (smoke-2)`, `e2e (visual)` and, when a PR
adds or changes a browser spec, `e2e (repeat)`. One more job named `e2e` passes only if every leg that
started did; it is the one branch
protection and `deploy.needs` require, so the required checks did not change. In full mode the
two smoke legs each run half the smoke (`--shard=1/2`, `--shard=2/2`) and the visual leg runs
the matrix. In scoped mode `smoke-1` runs the scoped e2e and `visual` the scoped visual.
`check:e2e-reach` fails if a shard step goes missing.

`repeat` runs each new or changed spec once late, then up to 10 times and at most 150 test runs in all
([`FLAKY_TESTS.md`](FLAKY_TESTS.md#tests-that-race-the-app)). When the changed spec files hold more than
50 tests, it runs them late and warns that it did not repeat them.
It costs 2 to 8 runner minutes a start, plus about 5 s a test for the late run: 94 s for 2 tests on its
first run, before late runs. Half the changes to reach
`main` in the 30 days to 2026-12-19 touched a spec, so expect about 10 starts a week.

Measured on CI's full mode:

| Run                                             | Smoke                | Visual  | `e2e` wall clock |
| ----------------------------------------------- | -------------------- | ------- | ---------------- |
| Dependabot #318, 2026-11-16 (one job)           | 7m12s + playback 21s | 2m19s   | 11m31s           |
| #332 first run, 2026-12-08 (one job, all specs) | 11m38s (failed)      | not run | ~15m with visual |
| #332 in legs, 2026-12-08 (run 48005067772)      | 8m04s and 6m21s      | 3m05s   | 8m50s            |

The single job was over the 10-minute budget before the smoke reached every spec. The smoke then
grew by the 22 newly reached files and the 11 behaviour specs added the same week.
Parallel legs cost runner minutes ([§ Runner budget](#runner-budget)), not wall clock
([`CI_CHECK_VALUE.md`](CI_CHECK_VALUE.md)). Each leg adds about 30s of setup on warm caches. The
`e2e` wall clock runs from the scope job to the aggregator; the slower smoke shard sets it, so
rebalance with a third shard before it nears 10 minutes. The advisory production-build lane took
7m08s in the same run and runs beside the legs.

See [`docs/TEST_STRATEGY.md`](TEST_STRATEGY.md) and [`docs/ENGINEERING_HEALTH.md`](ENGINEERING_HEALTH.md).

## CI behavior

The workflow detects changed paths (PR base or push parent):

| Changed paths                                                                                   | Vitest                                                                        | E2e                                                | Visual                                           |
| ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------ |
| `src/shared/**`, `src/types/**`, `vite.config.*`, `vitest.config.*`, `package*.json`, workflows | Full `npm test`                                                               | Full smoke: every spec, minus `@soak` and `@flaky` | Full matrix, **blocking**                        |
| 1–3 apps `src/<app>/**` only (no shared)                                                        | Scoped via `run-changed-app-tests.mjs` (`--retry=1` in CI) + repo-wide guards | Scoped e2e via `run-scoped-e2e.mjs` (≤3 apps)      | Scoped via `run-scoped-visual.mts`, **blocking** |
| Only `*.md` files                                                                               | Skipped locally (`docs-only` presubmit); CI runs it, since guards read docs   | Skipped: no page loads a `.md` file                | Skipped                                          |
| Push to `main` with code a pull request already passed on                                       | Skipped                                                                       | Skipped                                            | Skipped                                          |

Vitest scoping mirrors local `npm run test:changed-apps` in CI when the diff touches ≤3 apps and not `src/shared/**`. E2e changes still trigger full smoke via cross-cutting detection in the workflow.

### Repo-wide guards always run

A scoped run is `src/<app>` **plus every repo-wide guard test**. A guard test is any test under
`src/shared/**` that reads files off disk (`node:fs`, `import.meta.glob`), minus the slow-by-name
ones (`*regression*`, `*audit*`, `*benchmark*`, `*stress*`, `*.integration.*`). Import boundaries
forbid shared code from importing an app, so reading disk is the only way a shared test can govern
app code — which makes the set derivable. [`scripts/repoWideGuardTests.mjs`](../scripts/repoWideGuardTests.mjs)
computes it; a new scanning guard joins by existing. About 35 files, ~15s.

Why: until 2026-10-27 this was a hand-written list of three. `sidecarBatchTolerance.test.ts` walks
`src/**` for Drive downloaders and was not on it, so #287 (Lyrefly only) merged an unguarded
downloader with CI green, and the guard then failed in unrelated pre-commit hooks. Replaying #287's
diff through the new runner fails on that guard. `ciScopeGuardrails.test.ts` fails if the runner goes
back to a list or the derivation misses a shared test that reads files.

The pre-commit hook (`test:staged`) runs them too for an app-only commit.

**Intentional asymmetry (documented, not drift):** on cross-cutting diffs CI runs **full Vitest** while local presubmit stays **scoped** (`test:changed-apps`). Local optimizes wall time before push; CI is the merge gate and pays the full cost once. Every other check runs identically in both places (`check:*` contract scripts, lint, typecheck, knip, build, playback regressions).

**Push parity:** On `push` to `main`, scoped e2e **must** receive `${{ github.event.before }}` as the merge base (same as scoped Vitest). Calling `node scripts/run-scoped-e2e.mjs` with no argument defaults to `origin/main` (= `HEAD` on push) and silently runs **full smoke** — see `ciScopeGuardrails.test.ts`.

**Workflow / e2e-only commits:** Touching `.github/workflows/` or `e2e/**` forces **full** smoke in CI even for single-app muscle/encore diffs. Expect unrelated perf/layout flakes; fix root cause or use scoped paths in a follow-up commit. Locally, the few workflows that open no page, such as `deploy-session-bff.yml`, start no browser test (`NO_PAGE_WORKFLOWS` in [`changedFiles.mjs`](../scripts/lib/changedFiles.mjs)).

### Full smoke runs every spec

`npm run test:e2e:smoke` is `playwright test --project=e2e --grep-invert "@soak|@flaky"`: every spec the
Playwright `e2e` project discovers, wherever it lives (`e2e/smoke/`, `e2e/`, `src/<app>/e2e/`). CI
full mode, the nightly and the weekly health job all run it. `e2e/playback-ui-regressions.spec.ts` is
part of it; it used to be a separate step.

Until 2026-12 the full smoke matched `e2e/smoke/*.spec.ts` only. The 16 specs under `src/<app>/e2e/`
ran on their own app's PRs and nowhere else, so a Dependabot bump that broke Forms, Drums or Cats
merged green. Six root-level `e2e/*.spec.ts` files ran in no job at all, and the nightly never ran
the playback regressions.

`npm run check:e2e-reach` (CI `checks` job and presubmit) keeps it that way. It asks Playwright for
every test it discovers, reads the commands CI full mode and the nightly run (following `npm run`
into `package.json`), and fails when one of them does not select a test. It also fails on a
`*.spec.ts` file Playwright never discovers. The only exemption is by tag: CI full mode skips
`@soak` and quarantined `@flaky` tests, which the nightly runs (`LANE_EXEMPT_TAGS` in [`scripts/e2eReach.mjs`](../scripts/e2eReach.mjs)).
Visual specs need no exemption: their own `test:e2e:visual` step counts. Unit tests for the parsing:
`src/shared/e2eReach.test.ts`.

**Where to put a new spec:** anywhere Playwright discovers it. It runs on full-mode CI and nightly by
existing. To also run it on its own app's scoped PRs, name it `e2e/smoke/<app>-*.spec.ts` or list it
in `APP_SMOKE_SPECS`.

## Runner budget

This repo is public, so GitHub's standard runners are free and the billing page shows $0 billable.
The budget exists to notice waste, not to save money. Budget: **3,500 runner minutes in 7 days**.

Over the 30 days to 2026-12-18 CI used 5,583 minutes. Two thirds was pull request and nightly work
that found things. The rest repeated work already done:

| Waste                                                                | Minutes     | What stops it now                                                                         |
| -------------------------------------------------------------------- | ----------- | ----------------------------------------------------------------------------------------- |
| 29 of 36 `main` runs tested code their PR had just passed            | 903 / 30d   | [`ciTestedTree.mjs`](../scripts/ciTestedTree.mjs): skips Vitest, e2e, and hooks ratchet   |
| 17 of 30 nightlies audited a commit that had already passed          | 718 / 30d   | [`nightlyNeeded.mjs`](../scripts/nightlyNeeded.mjs): skips, weekly minimum                |
| Markdown, unit tests, and `docs/ci-failures/` ran browser e2e        | ~120+ / 30d | `scope` strips non-browser files before setting `e2e_mode`                                |
| `e2e-prod-build` ran full smoke on every 1-app PR and every `main`   | ~1,700 / 7d | [`ciTestedTree.mjs`](../scripts/ciTestedTree.mjs) (`--prefix tested-prod-tree-`) + scope  |
| Idle `smoke-2` (scoped) and 2 extra legs (skip) booted empty runners | ~350 / 7d   | [`ciE2eLegs.mjs`](../scripts/ciE2eLegs.mjs) omits legs with no work for `e2e_mode`        |
| CodeQL re-scanned every `push: main` after scanning every PR         | ~250 / 7d   | `codeql.yml` runs on PRs + weekly `main` schedule                                         |
| `live-site` ran after failed `CI/CD` pushes that skipped deploy      | ~40 / 7d    | `live-site.yml` requires `workflow_run.conclusion == 'success'` and checks out `head_sha` |
| 9 GB of artifacts kept for the default 90 days                       | none        | `retention-days`, at most 14                                                              |

Replaying the initial 30-day sample under the first two rules gives 4,360 minutes, 22% less; the 2026-12-30 cuts remove another ~2,400+ minutes/week of duplicate/idle runs during high-velocity weeks.

**Same code on `main`.** The `scope` job uploads an artifact named after the git tree hash, which
identifies the exact contents of every file. A push to `main` looks for a green pull request run with
the same hash. `checks` and `build` still run, and the deploy still needs all four required jobs. If
`main` moved since the pull request ran, the hash differs and everything runs. If the lookup fails,
everything runs. A manual or `deploy-stale-main` run always tests everything.

Skip **steps**, never the `vitest` or `e2e-legs` jobs: GitHub skips a job when any job above it was
skipped, so a skipped test job would silently skip the deploy.

**Guardrails.** `check:workflows` (presubmit and CI) runs
[`workflowCost.mjs`](../scripts/workflowCost.mjs). It fails on a runner that is not known to be free,
a job without `timeout-minutes` (a hung job runs 6 hours by default), an artifact without
`retention-days`, a pull request workflow that does not cancel superseded runs, and a schedule that
fires more than once an hour.

**Alarm.** `weekly-engineering-health.yml` adds up the last 7 days and opens a `ci-cost` issue when
they pass the budget, then closes it when they do not. The busiest 7 days in the sample used 3,709
minutes before these rules and would use about 3,200 after. Raise the number only for work you chose to add.

### One launch per scoped run

`run-scoped-e2e.mjs` asks Playwright for its test list, picks the changed apps' tests, and runs them in
one launch with one worker. It used to launch Playwright, a dev server and a browser for every spec
(about 35 times for Encore). A spec or grep that matches no test fails the run before any browser opens.
Every spec now runs even after one fails, so a single run shows every failure.

## What a scoped e2e run holds

Every app's run has its boot test, its phone check and its `e2e/smoke/<app>-*.spec.ts` files, with no
list. Add a row to `APP_SMOKE_SPECS` in [`scripts/run-scoped-e2e.mjs`](../scripts/run-scoped-e2e.mjs)
only for a spec under another name.

## Related

- [`docs/CI_RELIABILITY.md`](CI_RELIABILITY.md)
- [`docs/E2E_SMOKE_CONVENTIONS.md`](E2E_SMOKE_CONVENTIONS.md)
