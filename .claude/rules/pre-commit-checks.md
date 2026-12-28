<!-- AUTO-GENERATED from .agents/rules/pre-commit-checks.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

> Require running pre-commit checks before considering a task complete

# Pre-commit verification

Run **`npm run presubmit`** before telling the user a task is done and before suggesting `git commit`. It mirrors CI's blocking gates (guardrail contracts, lint, knip, typecheck, build, scoped Vitest + scoped e2e). `.husky/pre-push` runs the same `presubmit` by default; the **full cross-app e2e smoke + playback** run in **CI as a required merge check** (a full local run needs browsers for every app and exhausts RAM on a laptop, flaking render-sensitive specs). Opt into the full local gate with **`LABS_FULL_E2E_PUSH=1 git push`** before a risky cross-app change. Subsets while iterating are fine; always finish with presubmit.

- **Zero ESLint warnings in files you touched** — verify with `npx eslint <changed-files>`; fix `react-hooks/exhaustive-deps`, Fast Refresh (`only-export-components` — keep hooks in `use*.ts`, helpers in `*Utils.ts`), and `no-console` instead of deferring them.
- **Run one heavy gate at a time on this machine**, in the background ([`docs/CI_RELIABILITY.md`](../../docs/CI_RELIABILITY.md)). Put `node scripts/with-gate-lock.mjs` in front of test suites, builds and browser scripts; a hook denies them without it. If one fails, read the failure before you blame the machine, then rerun once. The same failure twice needs a cause, not a third run. A test that passes alone is not proven flaky: `encore-typing-latency` did, and it was a real lost-focus bug.
- **Never skip a git hook** (`LABS_SKIP_PRESUBMIT_PUSH=1`, `HUSKY=0`, `--no-verify`, `-n`) unless the owner says so in chat.
- **Flaky test (fails once, passes on retry)** → fix the root cause before re-running; rule [`flaky-tests.md`](flaky-tests.md).
- **Layout/CSS changes** → `npm run verify:layout`. **Shell/provider/route/entry-HTML wiring** → run `npm run presubmit` (build + scoped e2e) and hard-refresh affected routes; HMR hides wiring and cache bugs.
- Scoping details: [`docs/CI_PATH_SCOPING.md`](../../docs/CI_PATH_SCOPING.md).
