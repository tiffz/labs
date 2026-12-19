# CI path scoping (Labs)

Reduce agent/human wait time by running **narrower checks locally** and **scoped e2e in CI** when a PR only touches one app.

Full merge bar unchanged for cross-cutting changes: presubmit + full CI on `src/shared/**`, tooling, or multi-app diffs.

## Local (agents)

| Command                                     | When                                                         |
| ------------------------------------------- | ------------------------------------------------------------ |
| `npm run presubmit`                         | Before declaring done — build + scoped Vitest + scoped e2e   |
| `npm run test:staged`                       | Husky pre-commit Vitest (staged files only)                  |
| `npm run test:changed-apps`                 | Presubmit Vitest scope vs `main` (≤3 apps → app + guards)    |
| `npm run verify:layout`                     | After layout/CSS on primary surfaces (mandatory in UX skill) |
| `npm run test:fast`                         | Full fast suite (~3 min); before merge when shared touched   |
| `npm run presubmit:push`                    | Before **push** — presubmit + full e2e smoke                 |
| `node scripts/run-scoped-e2e.mjs`           | Faster e2e when only one app changed                         |
| `npm run report:ci-health`                  | Weekly CI success rate baseline                              |
| `npm run report:test-duration`              | Quarterly test ROI audit                                     |
| `node scripts/diff-change-class.mjs --json` | Inspect presubmit scope (docs-only / e2e-only / default)     |

### Presubmit diff classes

| Class       | Paths (only)                            | Skips                        |
| ----------- | --------------------------------------- | ---------------------------- |
| `docs-only` | `docs/**`, `*.md`, `.cursor/**`         | build, Vitest, e2e           |
| `e2e-only`  | `e2e/**`, `playwright.config.ts` + docs | Vitest (`test:changed-apps`) |
| `default`   | everything else                         | —                            |

See [`scripts/presubmit.sh`](../scripts/presubmit.sh) and [`scripts/diff-change-class.mjs`](../scripts/diff-change-class.mjs).

## Time budgets (targets)

| Gate                       | Target   |
| -------------------------- | -------- |
| Pre-commit (`test:staged`) | ≤ 90s    |
| Presubmit                  | ≤ 5 min  |
| CI (scoped PR)             | ≤ 8 min  |
| CI (cross-cutting)         | ≤ 10 min |
| Nightly                    | ≤ 45 min |

Presubmit runs checks in dependency stages with intra-stage parallelism
(`scripts/presubmit-parallel.mjs`); scoped e2e runs alone so interaction-latency
budgets aren't skewed by concurrent CPU load. Soak-class specs (`@soak` in the
title: heap soaks, giant-asset loads) are excluded from PR-CI full smoke and run
nightly (`npm run test:e2e:soak`) plus in their own app's scoped e2e. The full
visual matrix runs, blocking, in CI full mode and nightly.

### The e2e job runs in parallel legs

CI's `e2e` work runs as four parallel jobs: `e2e (smoke-1)`, `e2e (smoke-2)`, `e2e (visual)` and
`e2e (repeat)`. A fifth job named `e2e` passes only if all four did; it is the one branch
protection and `deploy.needs` require, so the required checks did not change. In full mode the
two smoke legs each run half the smoke (`--shard=1/2`, `--shard=2/2`) and the visual leg runs
the matrix. In scoped mode `smoke-1` runs the scoped e2e and `visual` the scoped visual.
`check:e2e-reach` fails if a shard step goes missing.

On a PR, `repeat` runs each new or changed spec up to 10 times, and at most 150 test runs in all
([`FLAKY_TESTS.md`](FLAKY_TESTS.md)). When the changed spec files hold more than 50 tests, it only warns.

Measured on CI's full mode:

| Run                                             | Smoke                | Visual  | `e2e` wall clock |
| ----------------------------------------------- | -------------------- | ------- | ---------------- |
| Dependabot #318, 2026-11-16 (one job)           | 7m12s + playback 21s | 2m19s   | 11m31s           |
| #332 first run, 2026-12-08 (one job, all specs) | 11m38s (failed)      | not run | ~15m with visual |
| #332 in legs, 2026-12-08 (run 48005067772)      | 8m04s and 6m21s      | 3m05s   | 8m50s            |

The single job was over the 10-minute budget before the smoke reached every spec. The smoke then
grew by the 22 newly reached files and the 11 behaviour specs added the same week.
Parallel legs cost runner minutes, which are free on this public repo, not wall clock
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
| Docs / `.cursor` only                                                                           | Skipped locally (`docs-only` presubmit); CI unchanged                         | Full smoke (still fast)                            | Nightly full matrix (advisory)                   |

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

The pre-commit hook (`test:staged`) is not covered; it is a backstop, and presubmit + CI are the gate.

**Intentional asymmetry (documented, not drift):** on cross-cutting diffs CI runs **full Vitest** while local presubmit stays **scoped** (`test:changed-apps`). Local optimizes wall time before push; CI is the merge gate and pays the full cost once. Every other check runs identically in both places (`check:*` contract scripts, lint, typecheck, knip, build, playback regressions).

**Push parity:** On `push` to `main`, scoped e2e **must** receive `${{ github.event.before }}` as the merge base (same as scoped Vitest). Calling `node scripts/run-scoped-e2e.mjs` with no argument defaults to `origin/main` (= `HEAD` on push) and silently runs **full smoke** — see `ciScopeGuardrails.test.ts`.

**Workflow / e2e-only commits:** Touching `.github/workflows/` or `e2e/**` forces **full** smoke in CI even for single-app muscle/encore diffs. Expect unrelated perf/layout flakes; fix root cause or use scoped paths in a follow-up commit.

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

## Adding an app to scoped e2e map

Edit [`scripts/run-scoped-e2e.mjs`](../scripts/run-scoped-e2e.mjs) `APP_SMOKE_SPECS`:

```javascript
muscle: [
  'e2e/smoke/muscle-shell.spec.ts',
  'e2e/smoke/muscle-study-journey.spec.ts',
  { grep: '/muscle/', file: 'e2e/smoke/app-shells.spec.ts' },
],
```

## Related

- [`docs/CI_RELIABILITY.md`](CI_RELIABILITY.md)
- [`docs/E2E_SMOKE_CONVENTIONS.md`](E2E_SMOKE_CONVENTIONS.md)
