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
| `npm run report:ci-minutes`                 | Runner minutes by workflow and per merged pull request (last 7 days)            |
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
protection and `deploy.needs` require. In full mode the
two smoke legs each run half the smoke (`--shard=1/2`, `--shard=2/2`) and the visual leg runs
the matrix. In scoped mode `smoke-1` runs the scoped e2e and `visual` the scoped visual.
`check:e2e-reach` fails if a shard step goes missing.

**The smoke legs test a production build.** Each makes its own, with the e2e seed hooks in it
(`VITE_LABS_E2E_HOOKS=1`), and serves it with `vite preview` (`LABS_E2E_PREVIEW=1`). Until 2026-12-30
the legs used the dev server, and a second workflow, `e2e-prod-build`, ran the same tests on a
production build. On one commit (runs 52793348252 and 52793348229) both ran 543 tests, passed 529 and
skipped the same 14. The production build is what visitors get, it finds bugs the dev server hides, and
it runs the tests in 0.58 of the time. The dev server still gets the `visual` and `repeat` legs, the
nightly, and your own presubmit. The hooks never reach the site: `build` makes the build that deploys,
and [`check-prod-build-mode.mjs`](../scripts/check-prod-build-mode.mjs) fails if they are in it.

**Tests that read the console also run on the dev server.** React prints most warnings only in
development, so on the built site a test that expects no console errors misses them. Such a test
carries the tag `@dev-server`, and `e2e (visual)` runs all of them after its screenshots, in full and
scoped mode alike. There are 9, and they take about 10 seconds. They stay in the smoke legs too, about
8 test seconds more, because they also check what the page does on the built site.
`e2eDevServerTag.test.ts` fails on a test that reads the console without the tag.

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
rebalance with a third shard before it nears 10 minutes. These runs predate the production build.

See [`docs/TEST_STRATEGY.md`](TEST_STRATEGY.md) and [`docs/ENGINEERING_HEALTH.md`](ENGINEERING_HEALTH.md).

## CI behavior

On a pull request, the workflow detects the paths that differ from its base:

| Changed paths                                                                                                 | Vitest                                                                        | E2e                                                | Visual                                           |
| ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------ |
| `src/shared/**`, `src/types/**`, `vite.config.*`, `vitest.config.*`, `package*.json`, `scripts/**`, workflows | Full `npm test`                                                               | Full smoke: every spec, minus `@soak` and `@flaky` | Full matrix, **blocking**                        |
| 1–3 apps `src/<app>/**` only (no shared)                                                                      | Scoped via `run-changed-app-tests.mjs` (`--retry=1` in CI) + repo-wide guards | Scoped e2e via `run-scoped-e2e.mjs` (≤3 apps)      | Scoped via `run-scoped-visual.mts`, **blocking** |
| Only `*.md` files                                                                                             | Skipped locally (`docs-only` presubmit); CI runs it, since guards read docs   | Skipped: no page loads a `.md` file                | Skipped                                          |
| Push to `main` with code already tested in full ([§ Runner budget](#runner-budget))                           | Skipped                                                                       | Skipped                                            | Skipped                                          |
| Any other push to `main`, or a run started by hand                                                            | Full                                                                          | Full smoke                                         | Full matrix                                      |

Vitest scoping mirrors local `npm run test:changed-apps` in CI when the diff touches ≤3 apps and neither `src/shared/**` nor `scripts/**`. E2e changes still trigger full smoke via cross-cutting detection in the workflow.

### Repo-wide guards always run

A scoped run is `src/<app>` **plus every repo-wide guard test**. A guard test is any test under
`src/shared/**` that reads files off disk (`node:fs`, `import.meta.glob`), minus the slow-by-name
ones (`*regression*`, `*audit*`, `*benchmark*`, `*stress*`, `*.integration.*`). Import boundaries
forbid shared code from importing an app, so reading disk is the only way a shared test can govern
app code — which makes the set derivable. [`scripts/repoWideGuardTests.mjs`](../scripts/repoWideGuardTests.mjs)
computes it; a new scanning guard joins by existing. A diff of only docs and `e2e/` files runs the guards alone. About 75 files, ~25s.

Why: until 2026-10-27 this was a hand-written list of three. `sidecarBatchTolerance.test.ts` walks
`src/**` for Drive downloaders and was not on it, so #287 (Lyrefly only) merged an unguarded
downloader with CI green, and the guard then failed in unrelated pre-commit hooks. Replaying #287's
diff through the new runner fails on that guard. `ciScopeGuardrails.test.ts` fails if the runner goes
back to a list or the derivation misses a shared test that reads files.

The pre-commit hook (`test:staged`) runs them too for an app-only commit.

**Intentional asymmetry (documented, not drift):** on cross-cutting diffs CI runs **full Vitest** while local presubmit stays **scoped** (`test:changed-apps`). Local optimizes wall time before push; CI is the merge gate and pays the full cost once. Every other check runs identically in both places (`check:*` contract scripts, lint, typecheck, knip, build, playback regressions).

**Pushes to `main` never run scoped tests.** Code not yet tested in full may hold two merges nobody tried together, and the commit before it may have failed, so it gets full Vitest, the full smoke and the full matrix: see `ciScopeGuardrails.test.ts` and `ciCost.test.ts`.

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
existing. It also runs on its own app's scoped PRs if it sits in `src/<app>/**/e2e/` or its name starts
with the app's: `e2e/<app>-*.spec.ts`, in `smoke/` or not. List any other in `APP_SMOKE_SPECS`, or leave
it out with a reason in `SCOPED_SMOKE_EXCLUDE`; `scopedE2eSpecs.test.ts` fails on one in neither.

## Runner budget

This repo is public, so GitHub's standard runners are free and the billing page shows $0 billable.
The budget exists to notice waste, not to save money. Limit: **200 runner minutes per merged pull
request, over 7 days**. Fewer than 5 merges count as 5, since nightly runs cost the same in
a quiet week.

A flat weekly total only said the week was busy. In the five weeks to 2026-12-30, minutes went from
454 to 12,488 while this figure stayed between 91 and 147 (104 in the busiest week).

Over the 30 days to 2026-12-18 CI used 5,583 minutes. Two thirds was pull request and nightly work
that found things. The rest repeated work already done:

| Waste                                                                | Minutes     | What stops it now                                                                            |
| -------------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------- |
| 29 of 36 `main` runs tested code their PR had just passed            | 903 / 30d   | [`ciTestedTree.mjs`](../scripts/ciTestedTree.mjs): skips `checks`, `vitest`, e2e and ratchet |
| 17 of 30 nightlies audited a commit that had already passed          | 718 / 30d   | [`nightlyNeeded.mjs`](../scripts/nightlyNeeded.mjs): skips, weekly minimum                   |
| Markdown, unit tests, and `docs/ci-failures/` ran browser e2e        | ~120+ / 30d | `scope` strips non-browser files before setting `e2e_mode`                                   |
| `e2e-prod-build` ran the smoke legs' tests a second time             | ~3,200 / 7d | One run, on the production build (§ The e2e job runs in parallel legs)                       |
| Idle `smoke-2` (scoped) and 2 extra legs (skip) booted empty runners | ~350 / 7d   | [`ciE2eLegs.mjs`](../scripts/ciE2eLegs.mjs) omits legs with no work for `e2e_mode`           |
| CodeQL re-scanned every `push: main` after scanning every PR         | ~250 / 7d   | `codeql.yml` runs on PRs + weekly `main` schedule                                            |
| `live-site` ran after failed `CI/CD` pushes that skipped deploy      | ~40 / 7d    | `live-site.yml` requires `workflow_run.conclusion == 'success'` and checks out `head_sha`    |
| 9 GB of artifacts kept for the default 90 days                       | none        | `retention-days`, at most 14                                                                 |

Replaying the initial 30-day sample under the first two rules gives 4,360 minutes, 22% less; the 2026-12-30 cuts remove another ~2,400+ minutes/week of duplicate/idle runs during high-velocity weeks.

**Same code on `main`.** The `scope` job leaves a record of what its run tests: an artifact named after
the git tree hash, which identifies the exact contents of every file. `tested-tree-<tree>-full` means
every test. `tested-tree-<tree>-on-<base>` means only what differs from `<base>`: a docs or one-app
pull request. A push to `main` skips the `checks`, `vitest` and e2e jobs, and deploys, when it finds a
`full` record of its tree, or an `on` record whose base is the commit before on `main` and passes the
same question, back to a `full` record. The run behind each record must have passed every job that
`deploy` needs; an advisory job may still be going. So a docs merge never deploys a mix of two merges
that nobody tested together.

`build` still runs, because it makes what deploys. So does the opsec scan, in `scope`, because a squash
merge writes a new commit message. If `main` moved since the pull request ran, a record expired (14 days),
or the lookup fails, everything runs. A manual or `deploy-stale-main` run always tests everything.
Replayed on the 113 pushes from 2026-12-26 to 2026-12-30, 75 skip.

GitHub skips a job when any job above it was skipped, unless its `if` says otherwise. So `deploy` spells
out its rule: nothing above it failed or was cancelled, `build` passed, and a job may be skipped only when
`scope` says earlier runs tested this exact code in full. `scope` asks only on a push. A pull request would
answer with its own copy of the script, and GitHub lets a skipped required check pass. No answer means that
everything runs. `scripts/**` gets full Vitest for the same reason: the scoped runner lives there.
A pull request can still edit `ci.yml` itself and skip a required check; only review stops that. `ciCost.test.ts` works out from `ci.yml` which jobs run in each
case, and breaks each job in turn.

**Guardrails.** `check:workflows` (presubmit and CI) runs
[`workflowCost.mjs`](../scripts/workflowCost.mjs). It fails on a runner that is not known to be free,
a job without `timeout-minutes` (a hung job runs 6 hours by default), an artifact without
`retention-days`, a pull request workflow that does not cancel superseded runs, and a schedule that
fires more than once an hour.

**Alarm.** The weekly workflow opens a `ci-cost` issue above that limit, and closes it once back under.

### One launch per scoped run

`run-scoped-e2e.mjs` asks Playwright for its test list, picks the changed apps' tests, and runs them in
one launch with one worker. It used to launch Playwright, a dev server and a browser for every spec
(about 35 times for Encore). A spec or grep that matches no test fails the run before any browser opens.
Every spec now runs even after one fails, so a single run shows every failure.

On your machine, the browser specs you changed run first, once, with the test a second behind the page
([`FLAKY_TESTS.md`](FLAKY_TESTS.md#tests-that-race-the-app)), and leave the normal run. In CI the `repeat`
leg runs them late, and the smoke legs run them as normal.

## What a scoped e2e run holds

An app's run has its boot test, its phone check and its own specs: `e2e/smoke/<app>-*`, `e2e/<app>-*` and
`src/<app>/**/e2e/`, with no list. Add a row to `APP_SMOKE_SPECS` in
[`scripts/run-scoped-e2e.mjs`](../scripts/run-scoped-e2e.mjs) only for a spec under another name.

## Related

- [`docs/CI_RELIABILITY.md`](CI_RELIABILITY.md)
- [`docs/E2E_SMOKE_CONVENTIONS.md`](E2E_SMOKE_CONVENTIONS.md)
