# CI reliability (GitHub Actions)

How Labs keeps [GitHub Actions](https://github.com/tiffz/labs/actions) green and what to do when it flakes. Solo dev: **CI is the review gate** — see [`docs/PR_WORKFLOW.md`](PR_WORKFLOW.md).

## Workflow map

| Workflow                      | Triggers                                          | Blocking?            | Deploys Pages?                                              |
| ----------------------------- | ------------------------------------------------- | -------------------- | ----------------------------------------------------------- |
| **`CI/CD`** (`ci.yml`)        | Push/PR when code, docs, config, or assets change | **Yes** — merge gate | **Yes** — `deploy` job on `main` only, after the merge gate |
| **`Nightly Portfolio Audit`** | Schedule + manual                                 | No — early warning   | No                                                          |
| **`Rollback`**                | Manual                                            | N/A                  | Redeploy older SHA                                          |

## Merge gate (what must be green)

On PRs and `main`, `CI/CD` runs **parallel jobs** (each with `timeout-minutes` so hangs fail fast). The four **deploy-gating** jobs below are the required status checks; `deploy` needs them and `scope`. On `main`, code already tested in full skips all but `scope`, `build` and `deploy` ([`CI_PATH_SCOPING.md`](CI_PATH_SCOPING.md#runner-budget)).

| Job          | Contents                                                                                                                                               |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **`scope`**  | What changed, whether this code was already tested in full, and the opsec scan. Not a required check: when it fails, `e2e` fails                       |
| **`checks`** | Guardrail contracts (import boundaries, agent-docs, doc-links, ui-copy, css-important, catalogs, workflows), lint, typecheck, knip                     |
| **`vitest`** | Scoped (`run-changed-app-tests.mjs`) or full `npm test` per `scope`, with **one retry** in CI for rare worker teardown flakes; audio regression report |
| **`e2e`**    | Passes when every leg did: smoke on a production build, visual (with the `@dev-server` tests), repeat (see below). `e2e-prod-build` repeats its result |
| **`build`**  | Production build (artifact reused by `deploy` — no second compile on `main`) + advisory bundle report                                                  |

**Advisory in CI (non-deploy-gating), enforced in presubmit:** **`react-hooks-ratchet`** runs the held-off React Compiler `react-hooks/*` rules across `src` vs a committed baseline. It runs in presubmit (with `--cache`) and in CI as its own job — it shows red on a regression, but is not a required branch-protection check or deploy gate. See § Required status checks.

**Visual regression:** **both scoped and full-matrix diffs are blocking in `ci.yml`** (`run-scoped-visual.mts` for scoped diffs, `npm run test:e2e:visual` for cross-cutting/full diffs; classify diffs per `docs/VISUAL_JUDGE_RUBRIC.md`, skill `labs-visual-judge`). Full visual matrix, **coverage**, and **Lighthouse** also run **nightly** (`Nightly Portfolio Audit`).

## Pages deployment (single path)

Only **`ci.yml` → `deploy`** automatically calls `actions/deploy-pages` on push to `main`.

- **`rollback.yml`** also deploys Pages, but only via manual **`workflow_dispatch`** — it shares the same `pages-deploy-${{ github.ref }}` concurrency group so rollback and CI deploy cannot race.
- **`concurrency`** group `pages-deploy-${{ github.ref }}` with `cancel-in-progress: true` — rapid pushes cancel stale deploys; only latest `main` publishes.
- **`deploy` job** depends on `scope`, `checks`, `vitest`, `e2e`, and `build`; it waits 90s / 120s and retries `actions/deploy-pages` up to **three** times when an attempt fails (typical errors: `in progress deployment`, GitHub `Deployment failed, try again later`).
- Presubmit guard **`npm run check:workflows`** fails if more than one **automatic** workflow invokes `deploy-pages` (rollback excluded), and (via `check:ci-gating`) if `deploy.needs` drifts from the required-check set below.

### Required status checks (deploy-gating invariant)

**`deploy.needs` MUST equal the branch-protection required status checks, plus `scope`.** The deploy ships exactly what the merge gate approved. If a job gates the deploy but not the merge, a PR merges green (branch protection only enforces the required set) while that job is red — then the `main` push **skips `deploy`** with no red X, and prod silently goes stale. This is how #120/#121 merged but never deployed (`react-hooks-ratchet` gated the deploy but was not required). `scripts/check-ci-gating.mjs` enforces the repo half (`deploy.needs` == `scope` and the set below); keeping branch protection equal to it is the human half.

The gating set is exactly: **`checks`, `vitest`, `e2e`, `build`**. Branch protection has one more name,
**`e2e-prod-build`**, from when the production build had its own workflow. The smoke legs do that work now,
so the job of that name in `ci.yml` only repeats the result of `e2e`, on pull requests. Deleting the job
first would leave every pull request waiting for it. To drop it, the owner takes the name out of branch
protection, and then the job and its line in `check-ci-gating.mjs` can go. That saves 1 runner minute a run.
Verify:

```sh
gh api repos/tiffz/labs/branches/main/protection/required_status_checks --jq '.contexts'
# expect: ["checks","build","vitest","e2e","e2e-prod-build"] (order-independent)
```

**`react-hooks-ratchet` is intentionally advisory** — it runs on every PR and push and shows red on a regression (so you see it before merging), but it is **not** a required check and **not** a deploy gate. It is a debt ratchet (the 14 React Compiler rules, burned down over time), not a ship blocker; run it locally with `npm run check:react-hooks-ratchet` before pushing risky component changes. If you later decide react-hooks regressions should hard-block merges, add it to **both** `REQUIRED_CHECKS` in `scripts/check-ci-gating.mjs` **and** `deploy.needs`, then add it to branch protection.

When you change `deploy.needs`: update `REQUIRED_CHECKS` in `scripts/check-ci-gating.mjs`, this list, **and** branch protection — all three must agree.

Do **not** add a second Pages deploy workflow. Doc/asset path changes are covered by `ci.yml` path filters (`**.md`, images, `CNAME`, `LICENSE`, `public/**`).

## CI run cancellation

`ci.yml` uses workflow concurrency (`ci-${{ github.ref }}`, `cancel-in-progress: true`) so a newer push on the same branch cancels an outdated in-flight run — saves minutes and avoids confusing red runs on superseded commits.

## Merge queue (`merge_group`)

`ci.yml` listens to `merge_group` so GitHub Merge Queue can test each speculative merge commit (or small batch) before fast-forwarding `main`, preventing `merges-crossed` regressions when parallel agent PRs land close together.

- **Scope on `merge_group`:** `checks`, `build`, and `vitest` run in full; `e2e` runs in full for any browser-facing diff and skips only non-browser diffs (`docs/`, rules, unit tests); `e2e-prod-build` mirrors `e2e`; `deploy` and `page-pictures` stay off.
- **No double test on `main`:** `scope` records the merge-group tree (`ciTestedTree.mjs --record`), so the `push` to `main` after fast-forward sees `tested=true` and runs only `build` + `deploy`.
- **Enabling the queue:** in GitHub Settings → Rules → Rulesets (or branch protection on `main`), enable **Require merge queue** with **Squash** after any open merge-commit PR has landed.

## Changing workflows safely

Before merging edits under `.github/workflows/`:

1. Run **`npm run check:workflows`** (also in presubmit when workflow files change).
2. Run **`npm run presubmit`** locally.
3. Open a PR; confirm **`test`** is green before merge.
4. After merge to `main`, confirm **`deploy`** on the latest run succeeded (not an older cancelled run).
5. If deploy failed with Pages race, confirm the inline retry step ran or re-run the deploy job manually.

Skill: **`labs-babysit-pr`**. When adding checks, prefer extending the matching `ci.yml` job (`checks` / `vitest` / `e2e` / `build`) over new workflows unless there is a strong isolation reason (see nightly flakiness).

## Failure triage

Start with `npm run report:ci-failure -- <run-id>`, then skill `labs-ci-failure`
([`CI_FAILURE_LOOP.md`](CI_FAILURE_LOOP.md)). New causes go in [`docs/ci-failures/`](ci-failures), not in
this table, which keeps older symptoms.

| Symptom                                                         | Likely cause                                                                                                   | Fix                                                                                                                                                                                                                                          |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `in progress deployment` on **deploy**                          | Two deploys raced (historical) or external Pages activity                                                      | Deploy job auto-retries after 90s / 120s; confirm single deploy path                                                                                                                                                                         |
| `Deployment failed, try again later` on **deploy**              | Transient GitHub Pages API flake (both attempts can fail within seconds)                                       | Push a new commit or re-run the **entire** workflow — not `--failed` deploy-only (see next row)                                                                                                                                              |
| `Multiple artifacts named "github-pages"` on deploy re-run      | Re-running **only** the failed `deploy` job in the same workflow run uploads a second Pages artifact           | Re-run the full workflow (`gh run rerun <id>`) or push a new commit; do **not** use `gh run rerun <id> --failed` for deploy-only recovery                                                                                                    |
| Gesture collections scroll perf flake (50.1ms on 50ms budget)   | Scroll perf helper counted intentional `stepDelayMs` pacing in frame samples                                   | Fixed measurement; budget later made **advisory** (`reportGestureCollectionsScrollBudget`) — frame timing on CI is runner-dominated, deterministic `toHaveCount` is the gate                                                                 |
| Knip / lint / typecheck failed                                  | Real regression                                                                                                | Fix code                                                                                                                                                                                                                                     |
| Vitest timeout at 10s on lazy-import test                       | `findBy*` timeout > `testTimeout`                                                                              | Preload in `beforeAll`; raise `it` timeout — see `docs/FLAKY_TESTS.md`                                                                                                                                                                       |
| Story `App.test.tsx` flake on CI                                | Same — cold dynamic imports vs 10s cap                                                                         | Fixed via preload + explicit test timeout                                                                                                                                                                                                    |
| E2e smoke parse error                                           | Syntax error in imported TS                                                                                    | Fix source; run smoke locally                                                                                                                                                                                                                |
| Visual step warning, job green                                  | Expected — visual is advisory on **cross-cutting** diffs (scoped diffs block)                                  | Inspect artifact; classify per `docs/VISUAL_JUDGE_RUBRIC.md`; update baselines intentionally or fix                                                                                                                                          |
| Scoped visual step failed the `e2e` job                         | Changed app's routes drifted from Linux baselines                                                              | Skill `labs-visual-judge`: fix must-fix rows, or import intentional actuals via `scripts/import-visual-baselines-from-artifacts.mjs`                                                                                                         |
| Workflow red after push but newer push exists                   | Cancelled superseded run (GitHub shows red)                                                                    | Check **latest** run on branch — not cancelled rows; older commit rows stay red even after a later green deploy                                                                                                                              |
| `ci:watch` exits `could not resolve PR` on `main` push          | Watcher only accepted PR numbers; direct `main` pushes have no PR                                              | `npm run ci:watch -- main` or pass the workflow run id (`npm run ci:watch -- <run-id>`)                                                                                                                                                      |
| Playwright flake masked by retry                                | Historical policy drift                                                                                        | `playwright.config.ts` uses `retries: 0` — fix root cause per FLAKY_TESTS                                                                                                                                                                    |
| Muscle WebGL e2e timeout / perf-budget flake                    | Heavy WebGL specs run ~2.5x slower on CI software WebGL (SwiftShader); frame-time measures runner GPU, not app | **Removed** `muscle-full-body-skeleton` + `muscle-orbit-perf` (low ROI; deterministic guardrails `muscleAssetPerfBudget.test.ts` + `canvasPerfGuardrails.test.ts` cover the real causes). See `docs/TEST_STRATEGY.md` § Low-ROI test removal |
| Playback UI flake (Stanza card `button` → `<a>`)                | Link rollout changed library cards; e2e still targeted `button.stanza-library-card`                            | Use `clickStanzaLibraryCard()`; guardrail `e2eSelectorGuardrails.test.ts`                                                                                                                                                                    |
| Sight LCP advisory flake (~3250ms vs 3000ms)                    | Sample started before practice shell painted                                                                   | Wait for practice chrome; budget 3500ms — `layout-advisory.spec.ts`                                                                                                                                                                          |
| Interaction budget flake (~450ms vs 400ms) under parallel smoke | Cold first interaction + 4 workers on shared CI runner                                                         | Warmup action + `RELAXED_INTERACTION_BUDGET_MS`; see `words-practice-interaction.spec.ts`                                                                                                                                                    |

## Local pre-push memory (dev machines)

Running the **full cross-app e2e** (browsers for every app) locally exhausts RAM on a 16GB laptop with a browser/Zoom open, tipping it into swap and flaking render-sensitive specs (`e2e/playback-ui-regressions.spec.ts` — a load artifact, not a real regression: they pass in seconds standalone and in CI). So:

- **`.husky/pre-push` defaults to `presubmit`** (lint, typecheck, build, Vitest, scoped e2e for changed apps — low memory). The **full e2e smoke + playback run in CI** as a required merge check, not on every local push. Opt into the full local gate with **`LABS_FULL_E2E_PUSH=1 git push`**.
- **Local parallelism is capped** for whatever e2e does run (CI is uncapped — dedicated RAM): Playwright `workers: 2`, Vitest `maxWorkers: 3`, `!CI`-gated, overridable via `LABS_E2E_WORKERS` / `LABS_VITEST_WORKERS`. `LABS_E2E_PREVIEW=1` runs e2e against a production `vite preview` build (needs `npm run build` first); `npm run test:e2e:prod` builds with the seed hooks (`VITE_LABS_E2E_HOOKS=1`) and runs the smokes, as CI's smoke legs do. All enforced by `src/shared/toolingConfigGuardrails.test.ts`.
- **One heavy gate at a time, machine-wide.** `scripts/with-gate-lock.mjs` wraps `presubmit`, the pre-commit hook, `test:fast`, `test:e2e:smoke`, `typecheck:full`, `look` and `check:react-hooks-ratchet` in one lock that every worktree shares (macOS only; CI and Linux run the commands directly). A second gate prints who it is waiting for, then runs. Gates run in the order they came. A branch cut before [PR 406](https://github.com/tiffz/labs/pull/406) has an older script that gives up its place every minute, so newer branches always go first: one push waited three hours. Run it through a newer checkout's copy, which also covers the hook's own calls: `node <newer checkout>/scripts/with-gate-lock.mjs git push`. Measured 2026-12-18: a presubmit that began at load 2 reached load 83 because three other worktrees started `tsc` and ESLint beside it, and it failed three unrelated specs (`gate-overload`). Sessions still started tools with bare `npx`: on 2026-12-28 the laptop sat at load 15 with an unlocked ESLint at 450% CPU beside two sessions' browsers. So a Claude Code hook (`scripts/agent-hooks/heavyCommands.mjs`) now denies test suites, folder-wide lint, type checks, builds and scripts that open a browser unless they hold the lock, and names the command to run instead. ESLint on named files and Vitest on up to three named test files stay free. Other tools must use the npm scripts or `node scripts/with-gate-lock.mjs <command>`.
- **Each worktree runs its own hooks.** The files git runs (`.husky/_/h`, `pre-commit`, `pre-push`) are committed, so a worktree has them before `npm ci`. The Claude app points every worktree it makes at the main checkout's `.husky/_`, however old that is. In December 2026 that one was from October, so commits ran without this lock and the laptop reached load 170. `scripts/use-own-hooks.mjs` undoes that after `npm ci` and at the start of `presubmit`.
- **The fast suite runs once per version of the code.** `scripts/once-per-tree.mjs` remembers a pass by git's tree hash, so a push does not repeat the run its commit just passed. Any changed file, staged or not, runs it again.
- **The lock also** keeps the Mac awake, gives e2e a dev server on a free port unless `LABS_E2E_PORT` is set, so a leftover one is not reused, and says so when a failed run spanned a sleep. A closed lid on battery still sleeps the Mac.
- **If a push still fails with the lock held,** treat it as real. `encore-typing-latency` was called a load flake for weeks; the search box was losing focus whenever nothing matched. Do **not** widen waits, add retries, skip the hook, or `git push --no-verify`.

## Failure audit, 2026-10-31

Measured from `gh run list` and the failing jobs' logs: every failed CI/CD run since 2026-09-01,
the two failed nightlies, and the gate failures in one long Lyrefly session.

**What failed, by cause:**

| Cause                                                          | Share                                  | Status                                                                   |
| -------------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------ |
| Intended UI change fails the blocking visual step once         | 4 of 5 CI failures in the last week    | Unavoidable without a local Linux renderer; `npm run visual:review`      |
| `encore-performance-signin` reached real Google                | Both `main` failures in October, 4 PRs | Fixed: fake GIS script, falsified                                        |
| Maqam read a menu before it opened (`allTextContents` no wait) | 1 `main` failure                       | Fixed                                                                    |
| Port test hashed two random paths into 800 ports               | 1 nightly (about 1 run in 800)         | Fixed: fixed paths, falsified                                            |
| Unused-exports ratchet **skipped itself** after the knip bump  | Silent: off in CI for weeks            | Fixed: gates changed files on a version mismatch, re-baselined at 6.42.1 |
| Local `node_modules` drifted from the lockfile                 | All 38 checkouts, 127 to 1063 packages | Fixed: `check:node-modules-sync` resyncs in presubmit and pre-commit     |
| Real regressions caught by pre-commit (types, tests, ratchets) | Most local hook failures               | Working as designed                                                      |

**Three patterns behind most of it:**

1. **Local gates did not run CI's toolchain.** Nothing reinstalled after a pull, so a checkout ran
   Playwright 1.63 and MUI 9.4 against CI's 1.64 and 9.5. A local failure on that machine is not
   evidence about CI, which is why several failures here got filed as "environmental" (see the
   memory-pressure section above): some may have been drift. Now the first presubmit step.
2. **Tests that touch production services fail on someone else's schedule.** The sign-in smoke
   stubbed the session service, the app fell back to Google, and the test raced Google's popup.
   Any e2e request that leaves `127.0.0.1` is a flake waiting for a slow day.
3. **A check that can skip itself will.** The ratchet's skip printed one log line and exited 0.
   A gate either gates or fails loudly; "skipped, see log" is off.

**Since done:** every spec now imports `test` from [`e2e/labsTest.ts`](../e2e/labsTest.ts), which
aborts requests to any host but this machine; `src/shared/e2eNetworkIsolation.test.ts` enforces it.
That closes pattern 2. See [`E2E_SMOKE_CONVENTIONS.md`](E2E_SMOKE_CONVENTIONS.md) § No request
leaves the machine.

**Not yet done:**

- **A local Linux renderer** (Docker or colima) would let presubmit run the scoped visual step,
  turning "push, fail, import, push" into one push. `npm run test:e2e:visual:docker` already exists.
- **Shared-touch fan-out.** Any `src/shared/**` edit runs the full Vitest and cross-app smoke,
  which is most of why presubmit runs past its 300s budget. Scoping shared modules by their real
  importers would cut it.

## Related

- [`.github/workflows/ci.yml`](../.github/workflows/ci.yml)
- [`docs/PR_WORKFLOW.md`](PR_WORKFLOW.md)
- [`docs/REGRESSION_WORKFLOW.md`](REGRESSION_WORKFLOW.md)
- [`docs/ROLLBACK.md`](ROLLBACK.md)
