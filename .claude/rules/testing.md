---
paths:
  - '**/*.test.ts'
  - '**/*.test.tsx'
  - '**/*.spec.ts'
  - '**/setupTests.ts'
  - 'vite.config.ts'
  - 'e2e/visual/**'
  - 'scripts/*visual*'
  - 'scripts/check-*'
  - 'scripts/presubmit*'
  - 'scripts/agent-hooks/**'
  - '.github/**'
  - '.husky/**'
  - '.agents/rules/**'
  - 'docs/AGENT_INVARIANTS.md'
  - 'docs/CONTINUOUS_PROCESS_IMPROVEMENT.md'
---

<!-- AUTO-GENERATED from .agents/rules/testing.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

> Read before you write or change a test, check, hook, workflow or guard, or a reference screenshot, and when a test fails only sometimes. Prove it can fail and that it earns its place

# Tests, checks and guards

## Can it fail?

**Break the code, watch the test fail for the stated reason, restore it, and say so in the commit.** If you cannot make it fail, say so and assert something weaker but honest. Each of these let a real bug ship under a green guard ([cases](../../docs/GUARDRAIL_SHAPES.md)):

1. It compares a constant with itself, or scores output with the code that made it.
2. The fixtures share the code's assumption. Vary what the bug depends on: both sample rates, both flag states.
3. It misses part of what it governs. Derive the set from the code, assert it is not empty, and exempt by name with a reason. A ban covers every spelling (`—`, `&mdash;`, `\u2014`).
4. The bug also satisfies it. When one side must win, assert the order, not the size of the gap.
5. It passes while a person can still see the bug. Assert the value that reaches the screen, and compare a label with the thing it labels.

## Is the cause true?

Answer these in the pull request before a lesson becomes a rule, invariant, root cause class, hook or guard. A test of what the user gets, for a bug you reproduced, needs none. A test that requires or bans a route, API or method needs all four.

1. **Why,** in layers, down to something this repo controls, never a person. Follow every branch. Mark each answer measured, read or inferred.
2. **What else fits?** Quote the raw failure. Name the likeliest rival cause, and a control that would come out differently if the rival were true, with its output.
3. **How far does it reach?** Say where else it could happen, or that this is one case.
4. **What does the guard assert?** What the user gets. Ban a way of doing it only when an ADR does.

**No control for question 2, no guard.** Fix the bug and log the question in [`PROCESS_BACKLOG.md`](../../docs/PROCESS_BACKLOG.md). Data loss is the exception: a test that fails on a constructed case may land first.

## Flaky tests

Read [`FLAKY_TESTS.md`](../../docs/FLAKY_TESTS.md). Fix the cause: preload lazy imports, mock timers, clean up animation frames and channels, use fixed data. In a browser test, listen before you act, and find and measure in one call.

- Never add Playwright retries. Vitest `--retry=1` in CI is only for documented worker teardown faults.
- Never set a `findBy` or `waitFor` timeout above `testTimeout` without raising that too.
- Prove it: three clean Vitest runs, or `npm run test:e2e:repeat -- <spec>`.
- A failure in CI: the fix lands with a record in `docs/ci-failures/` (skill `labs-ci-failure`).
- Quarantine for 7 days at most: `@flaky` and a dated reason on a browser test, or `*.flaky.test.ts` and a row in [`FLAKY_TEST_REGISTRY.md`](../../docs/FLAKY_TEST_REGISTRY.md).
- Slow tests stay off the fast path: `*.integration.test.ts`, or `regression`, `benchmark`, `audit` or `stress` in the name.
- A new main page or two-pane panel extends its `layout-heuristics` smoke.

## Reference screenshots

Skills `labs-visual-judge` and `labs-visual-regression`. Look at actual, expected and diff (`npm run visual:review`), and give each a tier from the [rubric](../../docs/VISUAL_JUDGE_RUBRIC.md).

- Never update a picture over a Tier 1 fault, or with a blind `--update-snapshots`. Escalate Tier 3, and any Tier 1 you cannot fix here, with the images.
- Take new pictures from Linux CI (`npm run visual:review -- --import`, plus `--include-new` for first ones), never from macOS. List each PNG in the commit with its tier row and reason.
- Judge the advisory warning on cross-app changes before you merge.

## Does the check earn its place?

[`CI_CHECK_VALUE.md`](../../docs/CI_CHECK_VALUE.md) has the hard cases. Name the fault it catches and what already catches it, then place it:

- **Blocking:** nothing else catches it, the harm is high or cannot be undone, it is right 95% of the time, the pull request can fix it, and it fits in 10 minutes.
- **Advisory:** real but noisy or slow. **Scheduled:** slow and not tied to one change; cap its time. Either must open a GitHub issue on failure and close it on success, in the same pull request ([pattern](../../.github/workflows/weekly-engineering-health.yml)). Nobody reads a log.
- **Deleted:** never caught anything, reversible and covered elsewhere; or wrong half the time with no plan to fix it. Record the fault now uncovered in [`ENGINEERING_HEALTH.md`](../../docs/ENGINEERING_HEALTH.md) § What we stopped doing.

A scheduled check red three times running becomes advisory, with a repair issue due in two weeks. If that lapses, delete it. A ratchet at 0 becomes a plain gate; one flat for 90 days gets a number and a date, or goes. Keep ratchet baselines per file.
