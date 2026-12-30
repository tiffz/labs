# Engineering health (Labs)

Quarterly snapshot of development-system quality. Update after each audit.

**Commands:** `npm run report:ci-health` · `npm run ci:causes` · `npm run report:test-duration` · `npm run report:bundle-size` · `npm run audit:lighthouse -- --smoke-all --production` · **Nightly Portfolio Audit** workflow (Vitest + Playwright + Lighthouse)

Weekly gate: [`.github/workflows/weekly-engineering-health.yml`](../.github/workflows/weekly-engineering-health.yml) (Mondays 09:00 UTC). Fails, and files or updates the `ci-health` issue, when `npm run ci:causes` has something to do; closes the issue when it has nothing. The success rate and the files with three or more fixes in 14 days are in the issue, but do not gate it.

## Response protocol: the weekly health job is red

**Its list becomes the first task of the next working session**, before feature work:

1. `npm run ci:causes` lists what to do: failures nobody has explained, fixes that did not hold, and causes
   still open.
2. Take the top one through skill `labs-ci-failure` ([`CI_FAILURE_LOOP.md`](CI_FAILURE_LOOP.md)).

## Targets (3-month)

| Metric                                                            | Target             | Last measured (2026-06-22)                                         |
| ----------------------------------------------------------------- | ------------------ | ------------------------------------------------------------------ |
| CI success rate (excl. cancelled), reported, not gated            | > 90%              | **68.8%** (32 actionable runs, 7d window 2026-06-29)               |
| Runs red for a reason other than the change (`npm run ci:causes`) | Falling each month | **24%** of 140 runs, week to 2026-12-20; 9% without one flaky test |
| Presubmit duration                                                | ≤ 8 min            | ~5 min (strict gates)                                              |
| Open quarantines                                                  | 0                  | 0 (registry rows + the `e2e-quarantine` issue)                     |
| Apps with CUJ doc                                                 | ≥ 12 / 21          | **22 / 22** (`src/*/CUJs.md`)                                      |
| Apps with layout smoke                                            | ≥ 8                | 8 + `layout-advisory.spec.ts` (Tier 3)                             |
| PROCESS_BACKLOG P1 open                                           | 0                  | Run manual audit                                                   |

## Mitigations (2026-06-22)

- Docs-only / e2e-only presubmit scoping
- Deterministic Encore Originals e2e seed helper
- Nightly coverage no longer advisory-only
- Bundle size advisory step in CI (post-build)
- Tier-3 advisory smokes (axe/LCP/truncation)

## Baseline (2026-06-22)

- Strict presubmit: build + scoped e2e + scoped Vitest (docs-only fast path)
- Pre-push: `presubmit:push` default-on
- Crash: `LabsErrorBoundary` + IndexedDB log; production crashes become `prod-crash` issues once the repo variable `VITE_LABS_CRASH_BEACON_URL` is set (ADR 0016 § Phase 2)
- Layout smokes: Encore, Gesture, Sight, Stanza, Zinebox, Muscle, Drums, Words
- All micro-apps: `React.StrictMode` on `main.tsx`
- Playwright CI retries: 0 (fix root cause; see [`FLAKY_TESTS.md`](FLAKY_TESTS.md))

## Blocking checks added

- **Page load gate** (2026-12-26, CI `build` job, about 30 seconds beside the longer `e2e` job).
  **Class:** downloads other than startup JavaScript, content that jumps as fonts arrive, icons that
  never draw. Nothing else saw them: every app shipped a 4 MB icon font for months. **Falsified:**
  the build from before the fallback fonts scores 0.187 in Melodia, against a limit of 0.05.
- **Accessibility and small text at 390px** (2026-12-26, inside `responsive-all-apps.spec.ts`, on the
  page load it already did). **Class:** contrast, names and roles on the rendered page. The axe
  helper before it loaded from a CDN that tests block, and counted that as a pass.

- **Effect lint rules** (2026-12-28, inside `npm run lint`). **Class:** an effect that resets a draft
  while someone types, and a slow answer that lands after a newer one. The React Compiler ratchet
  flags some of these lines, but cannot tell the harmful ones apart. **Falsified:** the rules flag the old version of
  11 of the 12 files fixed that day; the miss is in [`REACT_EFFECTS.md`](REACT_EFFECTS.md) § What checks
  this. **Cost:** no extra run. **Review** if half of its new hits need a disable comment.

## Checks on probation

Advisory lanes with a written promotion rule. Each files a GitHub issue when a run nobody watches goes
red, and closes it on green ([`CI_CHECK_VALUE.md`](CI_CHECK_VALUE.md) § The solo rule). Two kinds of
run count ([`scripts/ciUnattendedRun.mjs`](../scripts/ciUnattendedRun.mjs)): a push to `main`, and a
Dependabot PR. Dependabot PRs merge themselves on green required checks, and that merge starts no
workflow on `main` (GitHub runs none for pushes made with `GITHUB_TOKEN`), so the PR run is the only
run there is. #341 went red on this lane and merged with nothing filed before this changed. Only a
green `main` push closes the issue: the failures here can come and go, and one green PR run is not
proof.

- **`e2e-prod-build`** (added 2026-10-27, its own workflow `e2e-prod-build.yml` since 2026-12-13 so
  that a newer push to `main` cannot cancel it). The e2e smokes against `vite preview` of a
  `VITE_LABS_E2E_HOOKS=1` production build. **Class:** bugs dev StrictMode or the unminified dev
  bundle hides; nothing else covers it, because the `e2e` job runs the dev server. **Falsified:**
  reverting the `useLayoutEffect` in `LabsMaterialReactTable.tsx` fails
  `encore-repertoire-view-toggle.spec.ts` here and passes it on the dev server. **Promote** to a
  required check (add it to `deploy.needs`, `scripts/check-ci-gating.mjs` and branch protection)
  once 20 consecutive runs show no failure that was not a real defect. **Demote or delete** under
  the three-strike rule if it goes red three `main` pushes running without a real defect.
  **Record, 2026-12-27:** 80 runs since its last false alarm on 2026-12-20, 6 red, all real: a bug in
  the app (`words-link-gets-old-rhythm-back`), a mismatched ffmpeg update, and four runs of two merges
  that crossed. So it has earned promotion. #425 merged while it was red. `e2e-prod-build.yml` now
  fast-passes non-browser PRs in-job (no `paths-ignore` deadlock on doc PRs) so it is safe to require
  in branch protection.

## Newest blocking check

**`e2e (repeat)`** (added 2026-12-18, inside the required `e2e` check). **Class:** a browser test that
passes only sometimes, caught on the PR that adds or changes it. Nothing else covers it, because every
other lane runs a spec once. **Why it blocks:** an advisory result would let the test merge, and then
it blocks everyone. **Falsified:** a spec holding only `expect(Math.random()).toBeGreaterThan(9 / 24)`
failed 3 of its 10 repeats, and the command exited 1 (run locally, 2026-12-18). **Cost:** 94 s for 2
tests on its first CI run, and at most about 8 minutes. It starts only when a PR changes a spec. **Review**
after 10 failures, or if it becomes the slowest leg.

## Production monitors

Checks that look at the deployed site rather than a build of it. They cannot gate a merge, so their
only output is the issue they file.

- **`live-site`** (added 2026-12-13, `live-site.yml`). Loads every smoke route in
  `e2e/routeRegistry.ts` on https://labs.tiffzhang.com, nightly and after each CI/CD run on `main`.
  A route fails on an HTTP error, a wrong title or missing shell, an uncaught page error, any console
  error, the shared error screen, or an empty `#root`. A red run opens or comments on one `live-site`
  issue; two green runs in a row close it ([`scripts/liveSiteIssue.mjs`](../scripts/liveSiteIssue.mjs)).
  **Class:** breaks that exist only on the live site, such as a missing asset, a Pages or CDN fault,
  or a dev-only call left in a production build. Nothing else covers it: every other check builds
  the site itself. **Falsified:** a production build sabotaged four ways (an uncaught error, a render
  error, an empty `#root`, a missing app) failed exactly those four routes; a base URL with a bad path
  failed on the real host's 404; and its first run against the live site caught `/ui/` polling a
  dev-server endpoint. **No test retries:** a retry would pass a page that crashes on every other
  load. The spec loads a route a second time only when our own host failed a request on the first (a
  network error or a 5xx on the page or any of its files): GitHub Pages 503s turned it red three
  times in December 2026. **Falsified** through a proxy: one 503 passes, a lasting 503 fails, and a
  crash on every other load fails. **Demote or delete**
  under the three-strike rule if it goes red three runs running with no real defect behind it.

- **`prod-crash`** (added 2026-12-13, `crash-issues.yml`, hourly; off until the repo variable
  `VITE_LABS_CRASH_BEACON_URL` is set). Turns the crash beacon's digest into one issue per crash
  signature ([ADR 0016](adr/0016-client-crash-telemetry.md) § Phase 2,
  [`scripts/crashIssueSync.mjs`](../scripts/crashIssueSync.mjs)). **Class:** crashes real visitors
  hit after boot, in flows no smoke covers. `live-site` only sees boot. **Falsified:**
  `scripts/crashBeaconE2e.mjs` runs the real worker under `wrangler dev` against a fake GitHub API.
  Sabotaging the scrubbing, the per-IP limit, the mute rule and the threshold comment turned 11 of its
  checks red, and dropping the overflow timestamp turned 2 more red (45 checks now). A crash thrown in
  a production build in Chromium reached the worker, scrubbed.
  **Its own failure is written down too:** an unreadable digest or a hit cap opens a
  `prod-crash-pipeline` issue and fails the run.

## What we stopped doing

_(Record pruned tests, removed duplicate patterns, retired flaky quarantines each quarter.)_

- **The weekly 90% success-rate gate** (2026-12-20). A pass rate cannot tell a branch CI rightly
  stopped from a flaky test, so it kept the `ci-health` issue open with nothing to act on. **Now
  covered by:** `ci:causes --check`, which fails on any red run nobody has explained, and on any fix
  that came back. **Class now uncovered:** a rise in branches whose own faults only CI caught, which
  costs runner minutes but not stability. The rate is still in the issue and the job summary.

- **Re-testing unchanged code** (2026-12-18). A push to `main` skips Vitest and e2e when a pull
  request run passed on identical files, and the nightly skips a commit it already passed in full, for
  up to a week. No check was removed. **Class now seen less often:** a flaky test, which these repeat
  runs sometimes caught by luck. Pull requests and every nightly on new code still catch it. Details:
  [`CI_PATH_SCOPING.md`](CI_PATH_SCOPING.md) § Runner budget.
- Encore app-local Snackbar toasts for blocking-adjacent flows → `LabsFeedbackToast`
- StrictMode opt-out list (all apps migrated)
- **`check:tsc-ratchet` + `scripts/tsc-error-baseline.json`** (2026-08-21). Burned down from 172
  full-typecheck errors to 0, which is the endgame [`QUALITY_TOURNAMENT_2026-07.md`](QUALITY_TOURNAMENT_2026-07.md)
  prescribed for it. **Class now covered by:** `typecheck:full` as a plain gate, in both presubmit
  and CI. Nothing is uncovered — the ratchet at zero was a gate in costume, and presubmit was
  running `typecheck` (app config) beside it for a second full compile that could not fail
  independently.

Decide keep-vs-delete with [`CI_CHECK_VALUE.md`](CI_CHECK_VALUE.md), and record every deletion here
with the defect class it leaves uncovered.

## Session metrics (agents)

Track in retrospectives ([`labs-session-retrospective`](../.cursor/skills/labs-session-retrospective/SKILL.md)):

- Human UX correction rounds (count)
- Presubmit failures before green (count)
- Root cause class (existing labels)
- Token waste: re-discovered files (qualitative)
