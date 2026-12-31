# Flaky tests (Labs)

How to **fix** flaky Vitest/Playwright tests — not mask them with retries. Agents: read this when a test fails intermittently or when adding async/timer tests.

## Do not

- Increase timeouts blindly without fixing the root cause
- Set `findBy*` timeout **higher than** Vitest `testTimeout` (the whole test still aborts at `testTimeout`)
- Rely on CI `--retry=1` to green a PR without a code fix
- Use `Math.random()` or wall-clock sleeps without deterministic mocks

## Regression vs flake — diagnose before you retry

A test that fails once and passes on retry is **not automatically a flake**. A real
regression can be intermittent (timing- or order-dependent). Confirm the root cause
before quarantining or re-running:

1. Read the actual failure (assertion + values), do not assume.
2. Reproduce, ideally in isolation, then bisect the suspect commit.
3. Only call it a flake once you can name the non-determinism (timer, order, CPU
   contention, WebGL load) — otherwise treat it as a regression.

Example: PR #92's "flaky" Encore drum-config test was a real regression (a
`sessionStorage` write that should have been `localStorage`), mislabeled twice
before the root cause was found. Retrying would have shipped the bug.

## Common root causes

| Symptom                                                                | Likely cause                                                                                                                                                                                                                                                                                                         | Fix                                                                                                                                                                                                                                                                       |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Layout test fails now and then with a real-looking number              | The app opens on random content (Chords, Words), and some of it is too short or too long for the check                                                                                                                                                                                                               | Open fixed content by link: `/chords/?progression=...`                                                                                                                                                                                                                    |
| Passes locally, fails on CI                                            | Cold `import()` / lazy routes                                                                                                                                                                                                                                                                                        | Preload modules in `beforeAll`, or mock dynamic imports                                                                                                                                                                                                                   |
| Timeout at exactly 10s                                                 | `findBy*` waits 15s but `testTimeout` is 10s                                                                                                                                                                                                                                                                         | Raise **test** timeout (`it(..., 20_000)`) _and_ preload/mocks                                                                                                                                                                                                            |
| Passes alone (~3s), times out at 10s under full `test:fast`            | Heavy O(cases) matrix shares CPU with parallel workers                                                                                                                                                                                                                                                               | Raise **that** test’s `timeout` (e.g. `it('…', { timeout: 60_000 }, …)`); do not shrink coverage blindly — see `speechBubbleValidationHarness.test.ts`                                                                                                                    |
| Animation/timer flakes                                                 | Real `setTimeout` / rAF                                                                                                                                                                                                                                                                                              | Mock rAF (see `setupTests.ts`) or use `vi.useFakeTimers()` with cleanup                                                                                                                                                                                                   |
| E2e perf budget flakes                                                 | Single max frame / cold scroll or orbit                                                                                                                                                                                                                                                                              | Warmup burst before sampling; assert **p95** + separate spike max; CI-aware limits in `*PerfCore.ts`                                                                                                                                                                      |
| Playwright `expect.poll` never reaches its timeout                     | `poll`/`toPass` timeout set **above** the 30s `testTimeout`                                                                                                                                                                                                                                                          | Raise the **test** budget too: `test.setTimeout(ms)` ≥ sum of internal waits (e.g. heavy GLB load)                                                                                                                                                                        |
| Muscle WebGL canvas `toBeVisible` flakes in `test:e2e:smoke`           | 5s default too tight; parallel muscle smokes contend on software WebGL after presubmit                                                                                                                                                                                                                               | Use `expectMuscleCanvasReady(page)` (`e2e/helpers/muscleCanvas.ts`, **40s** per gate) — never the 5s default; heavy describes `test.describe.configure({ timeout: 90_000 })`                                                                                              |
| Muscle full-body skeleton `Test timeout 90000ms exceeded` on CI        | ~400k-tri atlas load + inventory publish runs ~2.5x slower on CI software WebGL; 90s cap with retries:0 red-failed the gate                                                                                                                                                                                          | **Removed** the spec (2026-06-29): the `missingRequiredBones` audit duplicated `fullBodyRuntimeInventory.test.ts` + `npm run muscle:audit-export`; atlas-loads smoke is covered by `muscle-study-journey`. Slow flaky e2e is the wrong tier for a data-completeness audit |
| Zinebox random unread under load                                       | Stale `throttledReplaceState(#/library)` from debounced search overwrote `#/read/` after `openReader` (reader UI visible, URL still `#/library`)                                                                                                                                                                     | Skip no-op search debounce; no-op `setLibraryParams`; `cancelPendingHistoryUpdates` in `openReader`                                                                                                                                                                       |
| `getBBox()` / layout reads come back 0 while element counts look right | `locator('… svg').evaluate(fn)` resolves the node and runs `fn` in two round trips; a redraw between them (`replaceChildren()`) hands `fn` a **detached** node. Its children still count, but every `getBBox()` / `getBoundingClientRect()` is 0. Seen: Maqam `drew nothing` when a jins-chip hover redrew the staff | Evaluate on a host that survives the redraw and `querySelector` the drawing inside the same call, so one call always sees one whole drawing; poll that call, not a separate readiness check (`maqam-playground.spec.ts`)                                                  |
| Essentia/WASM slow                                                     | Heavy integration in fast path                                                                                                                                                                                                                                                                                       | Name `*.integration.test.ts` — excluded from `test:fast`, run when beat files change                                                                                                                                                                                      |
| Muscle smokes time out locally in pre-push, on main too                | Default headless Chromium renders WebGL on SwiftShader (CPU). The full-body atlas took 167s to become ready on SwiftShader and 10s on the M1 GPU, measured back to back; with parallel agent sessions loading the machine, the 40s gates failed whatever the change                                                  | `playwright.config.ts` runs the `e2e` project on the real GPU locally on macOS (`--use-angle=metal`, `LOCAL_HARDWARE_GL`). CI and the `visual` project stay on SwiftShader. Opt out with `LABS_E2E_SOFTWARE_GL=1`. Do not widen the budgets instead                       |
| Nightly `@soak` job muscle timeout under load                          | The three `@soak` specs ran in parallel; the ~47s muscle atlas GLB decodes while the stanza/gesture heap-soak specs burn CPU on software WebGL, so the 180s cap is exceeded. Not a leak — the heap specs never breached their 1.55x budget                                                                           | `test:e2e:soak` pins `--workers=1` so soak specs run serially (scoped PR e2e runs specs directly, unaffected). Do **not** touch the 1.55x heap budget or add Playwright retries (`retries: 0`)                                                                            |
| `@soak` heap-growth assertion (stanza/gesture)                         | `performance.memory.usedJSHeapSize` grew past 1.55x baseline (`assertHeapGrowthWithinBudget`, `e2e/helpers/stanzaPlaybackSoak.ts`); Chrome-only, silently skipped where `performance.memory` is absent                                                                                                               | A real breach is a memory leak (blob URLs, prefetch cache, decode buffers) — fix the leak, never widen the budget. Warming laps before sampling the baseline is expected                                                                                                  |
| Mass Playwright `page.goto` `net::ERR_ABORTED` across apps             | Port **5173** held by a stale/`npm run dev` Vite that Playwright’s `webServer` cannot replace (`--strictPort`); or half-dead reused server                                                                                                                                                                           | Stop the process on 5173 (`kill $(lsof -ti :5173)`), re-run (`e2e-port-collision`). On macOS, gates under `scripts/with-gate-lock.mjs` get a free port, so this remains for bare `npx playwright` runs, Linux, and an explicit `LABS_E2E_PORT`                            |
| Muscle `.muscle-canvas-wrap.is-ready` timeout under parallel CI        | Full-body atlas + fundamentals smokes contend on software WebGL; 40s gate too tight when another muscle spec is loading GLBs on the same runner                                                                                                                                                                      | `expectMuscleCanvasReady` uses 90s on CI; `muscle-study-journey` runs serial within its describe                                                                                                                                                                          |
| Lyrefly gallery mobile visual height swings 844↔1280                   | `auto-fill` + `minmax(156px)` near 390px viewport: classic scrollbar gutter flips 2-col → 1-col and changes fullPage snapshot height                                                                                                                                                                                 | Pin `grid-template-columns: 1fr` under 480px (`.lyrefly-shelf__grid`); refresh baselines from **Linux CI** actuals only                                                                                                                                                   |

## Unit tests that share a worker

Vitest runs two groups. `isolated` starts every file from nothing. `shared` runs plain-logic files one
after another in the same worker, so libraries load once.

- **Our own modules start fresh for every file** ([`freshModules.ts`](../src/shared/test/freshModules.ts)),
  so a registry or cache that one file fills is empty for the next.
- **Globals and libraries carry over.** [`scripts/sharedSetupTests.mjs`](../scripts/sharedSetupTests.mjs)
  therefore keeps a file isolated when it contains a mock, a stubbed global, a fake clock or jsdom.

If a `shared` file passes alone and fails in the full run, put every file in one worker. That is the
hardest case, and it repeats exactly for a given seed:

```bash
LABS_VITEST_WORKERS=1 FAST_TESTS=true npx vitest run --project shared --sequence.shuffle.files --sequence.seed=1
```

A shuffled run with the usual three workers can miss a leak: ten of them did, because two files must
land on the same worker in the right order. If a new kind of change leaks, add it to `KEEPS_STATE`.

## Async + dynamic imports (React)

Pattern documented in [`STYLE_GUIDE.md`](../STYLE_GUIDE.md). Reference implementation: [`src/story/App.test.tsx`](../src/story/App.test.tsx).

1. **`beforeAll`** — await the same dynamic `import()` paths the component uses
2. **`it(..., timeoutMs)`** — Vitest test timeout ≥ expected async work
3. **`findBy*` timeout** — ≤ test timeout, with headroom for assertions after

### Check the library default against your own timeout

The suite-wide async budget is set once, in
[`src/shared/test/setupTests.ts`](../src/shared/test/setupTests.ts):
`configure({ asyncUtilTimeout: 4000 })`, guarded by `asyncUtilTimeout.test.ts`.

It is there because Testing Library defaults to **1000ms** while this suite allows
`testTimeout: 10000` — a 10x gap nobody picked, just two defaults meeting. Every async assertion
was giving up nine seconds before its own test was out of time, and the margin only ran out where
CPU was scarcest: the nightly's coverage run, 852 files across 6 workers. Two nights failed on a
`<Suspense fallback={null}>` boundary that resolves in ~60ms locally — 16x inside the old limit.

Two lessons worth more than the fix:

- **Preloading is not always the answer.** Step 1 above is the usual cure, and here it was measured
  and did almost nothing: 64ms cold → 56ms warm. The cost was React's Suspense re-render and the
  poll interval, not module loading. Measure which one you have before applying the remedy.
- **"Fails only under coverage" means contention, not instrumentation.** The same test passed in
  `test:fast` in the same job, and passed locally under `--coverage` in isolation. Reproducing it
  needs the whole suite's parallelism, so do not conclude the instrumentation is broken.

This is distinct from widening a timeout to hide a real race. Ask which you have: if the element
appears in tens of milliseconds and the code is deliberately async, the margin is the bug. If the
element appears only sometimes, the code is.

### The nightly coverage run is the slowest environment you have

Two nightly failures in three days, different tests, same shape: **a test with too little margin,
failing only under `test:coverage`.**

| Test                              | Budget                     | Actual           | Failed because                          |
| --------------------------------- | -------------------------- | ---------------- | --------------------------------------- |
| `ChordPlaybackSettingsPanel`      | 1000ms (`findBy*` default) | ~60ms            | 852 files × 6 workers starved it of CPU |
| `scoreGenerator.contentIntegrity` | 10000ms (`testTimeout`)    | **8346ms — 83%** | instrumentation ate the last 17%        |

Coverage instrumentation slows everything, and the nightly runs it on a cold cache across the whole
suite. A test that passes locally at 83% of its budget has no margin left for that.

Two rules follow:

- **`test:coverage` runs with `--testTimeout=30000`.** The slowdown is global and known, so
  compensate globally rather than tuning tests one nightly failure at a time.
- **An exhaustive matrix declares its own budget.** `it(..., 30_000)` with a comment saying why.
  A long test sitting just under the global default is a nightly failure waiting for any slowdown —
  and you will diagnose it as flakiness rather than as the arithmetic it is.
- **Profile the matrix before you budget it.** A bigger timeout only moved
  `scoreGenerator.contentIntegrity` from nightly failures to pre-commit failures: 30s held alone
  (5.9s) but not under the full `test:fast` load (35s). Generating every exercise × stage took
  ~85ms; the other ~2.8s was `expect()` called once per note, thousands of times. Collecting
  mismatches into an array and asserting once took it to ~150ms, so it stays in the fast path with
  the default budget. Per-element `expect()` in a hot loop is the shape to look for — and if the
  work itself is slow, move the file to `*.audit.test.ts` instead of raising its budget.

When a test fails **only** in the coverage run, check its duration against its budget before
looking for a race. If it is above ~50%, the margin is the bug.

## Slow tests vs fast presubmit

| Tier                                    | Filename convention             | When it runs                       |
| --------------------------------------- | ------------------------------- | ---------------------------------- |
| Fast (default)                          | `*.test.ts`                     | `test:fast`, scoped pre-commit     |
| Integration                             | `*.integration.test.ts`         | Beat-folder scoped runs, manual    |
| Regression / audit / stress / benchmark | in filename                     | Full `npm test`, CI, nightly       |
| BPM benchmark                           | `bpmDetectionBenchmark.test.ts` | `INCLUDE_BEAT_BENCHMARK=true` only |

| Quarantined (fix in 7 days) | `*.flaky.test.ts`; browser tests use the `@flaky` tag | Excluded from `test:fast` and PR browser runs (§ Quarantine policy) |

Add new **slow** tests using these conventions so pre-commit stays fast.

## Tests that race the app

A browser test races the app when it passes only while it keeps up with the page. On a slow runner it
falls behind and fails, on someone else's change. Repeating such a test rarely shows it. On 2026-12-26
CI ran every browser test five times, 1,860 runs, and one failed. Run once with the test made late,
seven failed, and an eighth on CI's slower machine. Each was a real race. So make the test late:

```bash
LABS_E2E_LATE_MS=1000 npx playwright test --project=e2e e2e/smoke/<spec>.spec.ts
```

The page then gets a second after every click, key press and navigation, and between finding an
element and measuring it ([`lateTest.ts`](../e2e/helpers/lateTest.ts)). A test that waits for the right
thing still passes. What fails:

| The test                                                        | Late, it                         | Write instead                                                                  |
| --------------------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------ |
| Clicks, then starts `waitForRequest` / `waitForEvent`           | Listens after the event has gone | Start the wait first, or record every event from page load and poll the record |
| Asks "is it playing now?" of a sound or song that ends          | Looks after the end              | Loop it, or wait for a record that it happened                                 |
| Finds an element, then measures it (`evaluate`, `boundingBox`)  | Measures a node a redraw removed | Find and measure in one call, from a parent that stays                         |
| Uses a lookup that fits one element only until a second appears | Finds two and stops              | `getByRole` with `exact`, which also skips hidden elements                     |
| Stubs a slow request with a fixed delay, to catch the progress  | Looks after the delay            | Let the test release the request once it has looked                            |
| Measures an action by reading the total right after it          | Counts what the page did next    | Mark the end of the action in the page, and count up to that                   |

It can miss a test that counts its own looks to tell time, such as "five the same in a row". Use the
page's clock. A test of the time between two actions, such as a double tap, cannot pass late: put
`test.skip(LATE_MS > 0, 'why')` in it. Click timings against a budget are not judged late.

## New and changed browser tests run late, then up to 10 times

`npm run presubmit` and `npm run test:e2e:scoped` run the browser specs you changed once late, in place of
their normal run, so a race fails before the push. A spec keeps its normal run too when it has a `@soak`
test, or it or a helper it imports reads `LATE_MS`, as the latency budgets do. Above 150 tests they all run as normal.

The `e2e (repeat)` leg runs every browser spec a PR adds or changes once late (above), then up to 10
times as normal, and the PR cannot merge until they all pass. A Stanza test passed all 3 CI runs on
its own PR, merged, then failed 9 of the next 21. When this leg fails, find what varies between runs.
Do not rerun it until it is green, and do not quarantine a test in the PR that adds it: fix it or
leave it out. The leg fails a PR that tries.

The leg skips `@soak`, `@flaky` and visual specs. When the changed spec files hold more than 50 tests
in all, it runs them late but does not repeat them, and prints a warning. Above 150 it does neither.

A fix in app code changes no spec, so the leg has nothing to repeat. Prove that fix yourself. Remove
any `@flaky` tag first, because the command skips tagged tests:

```bash
npm run test:e2e:repeat -- e2e/smoke/<spec>.spec.ts
```

It skips `@soak` and visual specs too. Run those with `npx playwright test --repeat-each=10 <spec>`.

Your Mac is faster than CI's runner. If a test already on `main` failed only on CI, put the fix and
an edit to its spec in one PR, so that CI repeats it there.

## Quarantine policy

Quarantine buys time to find the cause. It does not replace the diagnosis above. If the test found a
real bug, such as lost data or a dropped beat, fix the app instead.

**Browser test (Playwright).** Set it aside the same day when it has failed with the same error on two
branches that share no change, **and** passed on the same code. A test that fails every time on `main`
is a bug, not a flake. Put the reason on the test:

```ts
test('beat 1 lands', { tag: '@flaky', annotation: { type: 'quarantine', description: '2026-12-19: why, or a link' } }, …)
```

PRs and pushes skip it. The nightly runs it and keeps one GitHub issue that names each test and its
7-day deadline. The nightly skips a commit that already passed, so on a quiet `main` the issue can
be up to a week behind. `check:e2e-reach` rejects a tag with no dated reason. To bring the test back, fix the
cause and delete the tag and annotation. That changes the spec, so CI repeats it on that PR. Do not
move the date. Visual specs have no quarantine; judge the diff (skill `labs-visual-judge`).

**Unit test (Vitest).** The same two conditions apply. This keeps the test out of `test:fast` and
most pre-commit runs. CI's `vitest` check still runs it, so it can still block a merge. So does
pre-commit when you stage a Cats file, a regression test or a BPM benchmark file.

1. Rename to `*.flaky.test.ts`.
2. Add a row to [`FLAKY_TEST_REGISTRY.md`](FLAKY_TEST_REGISTRY.md) with a **7-day fix deadline**.
3. Vitest CI may use `--retry=1` only for documented worker-teardown class until eliminated.

**Both.** After the deadline, fix the root cause or delete the test. Do **not** rely on Playwright
retries (`playwright.config.ts` uses `retries: 0`).

## Agent checklist when a test flakes

1. Reproduce once with the **smallest** command (single file, not whole presubmit)
2. Read failure: timeout vs assertion vs worker teardown
3. Fix root cause (preload, mock, cleanup, deterministic fixture)
4. Run the file **3×** in a row: `for i in 1 2 3; do npx vitest run path/to/file.test.ts || break; done`.
   Browser spec: `npm run test:e2e:repeat -- <spec>`
5. If full-suite only: check timer/BroadcastChannel leaks in `afterEach`
6. If you cannot fix it now: § Quarantine policy
7. Failed in CI: the fix lands with a record in [`docs/ci-failures/`](ci-failures) (skill `labs-ci-failure`)

## Related

- [`.cursor/rules/flaky-tests.mdc`](../.cursor/rules/flaky-tests.mdc) — agent rule on test files
- [`docs/CI_PATH_SCOPING.md`](CI_PATH_SCOPING.md) — scoped pre-commit / presubmit
- [`docs/CI_RELIABILITY.md`](CI_RELIABILITY.md) — CI retries (last resort)
- [`src/shared/test/setupTests.ts`](../src/shared/test/setupTests.ts) — global mocks
