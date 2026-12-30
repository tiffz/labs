---
paths:
  - '**/*.test.ts'
  - '**/*.test.tsx'
  - '**/*.spec.ts'
  - '**/setupTests.ts'
  - 'vite.config.ts'
---

<!-- AUTO-GENERATED from .agents/rules/flaky-tests.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

> Read when a test fails only sometimes, or before you write a browser test or one with waits, timers or lazy imports. Fix the cause, never only retry or raise a timeout

# Flaky tests

Read [`docs/FLAKY_TESTS.md`](../../docs/FLAKY_TESTS.md) when a test fails intermittently, when adding async/timer/lazy-import tests, or when the user mentions flaky pre-commit/CI.

## Required behavior

1. **Fix the root cause** — preload dynamic imports, mock timers, clean up rAF/BroadcastChannel, use deterministic fixtures.
2. **Never** set `findBy*` / `waitFor` timeout **above** Vitest `testTimeout` without also raising the **test** timeout.
3. **Never** "fix" flakes by adding Playwright retries — `playwright.config.ts` uses `retries: 0`.
   3b. Vitest `--retry=1` in CI is allowed only for documented worker-teardown flakes until eliminated.
4. **Verify** with three consecutive runs: `for i in 1 2 3; do npx vitest run <file> || break; done`
   Browser test: `npm run test:e2e:repeat -- <spec>`: once late, then 10 in a row. CI does the same to every spec a PR changes.
   A test that fails late [races the app](../../docs/FLAKY_TESTS.md#tests-that-race-the-app): start listening before you act, find and measure in one call.
5. **Failed in CI** → the fix lands with a record in `docs/ci-failures/` (skill `labs-ci-failure`).
6. **Quarantine** for 7 days at most ([policy](../../docs/FLAKY_TESTS.md#quarantine-policy)). Browser test: `@flaky` tag and a dated reason on the test. Unit test: `*.flaky.test.ts` and a row in [`docs/FLAKY_TEST_REGISTRY.md`](../../docs/FLAKY_TEST_REGISTRY.md).

## Slow tests

- Essentia/WASM, multi-second integration → `*.integration.test.ts` (skipped in `test:fast`)
- Exhaustive matrices → `*regression*`, `*benchmark*`, `*audit*`, `*stress*` in filename

## Pre-commit speed

Pre-commit uses **`npm run test:staged`** (scoped to staged apps). Full `test:fast` runs when shared/tooling is touched. Do not add heavy tests to the default fast path.

Presubmit uses **`npm run test:changed-apps`** (vs `main`). CI still runs full Vitest on cross-cutting diffs.
