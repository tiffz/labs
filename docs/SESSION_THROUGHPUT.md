# Session throughput: background

Recipes and incidents behind the always-on rule
[`session-throughput.md`](../.agents/rules/session-throughput.md). Numbering differs from the rule. For
"resolve a control", see [`no-failure-as-valid-value.md`](../.agents/rules/no-failure-as-valid-value.md).

For **multi-bug / upgrade / spot-check** sessions, optimize for wall-clock and tokens:

1. **Spike before thrash** — one Playwright/CDP or unit repro that falsifies the hypothesis before editing a second subsystem. Prefer computed style / pixel pads over vision captions for clip/theme bugs.
   - **Layout and CSS hypotheses are cheap to test and expensive to guess.** Reading the cascade and predicting a fix has a poor hit rate: specificity maths said a `min-height` would fix an icon clip (it was a no-op — the guard wanted a font-size ratio), and an unreserved `#root` height looked like Zine Box's CLS (it measured identical, and the real cause was a loading state with `margin: 56px` and no height). Both cost a build-and-measure cycle to disprove. **Script the measurement first.**
   - **CLS recipe:** `PerformanceObserver` on `layout-shift` with `buffered: true`, then read `entry.sources[].node` plus `previousRect`/`currentRect` for the element and delta. Polling after load misses it — the shift usually lands in the first few frames.
   - Measure on `vite preview`, not the dev server: unbundled module loading distorts timing. CLS values themselves are geometry ratios and hold across both.
2. **Check `cascade-layer-token-override` early** after Tailwind `@layer` or MUI shared-CSS work (unlayered shared CSS beats layered app tokens).
3. **Timebox upgrade spot-checks** — smoke a small app set, then stop and split remaining bugs into follow-ups (`labs-split-to-prs`).
4. **Validating a concurrency or caching change means reproducing the COLD path.** Your machine is warm — caches populated, packages already fetched, dev server already built. CI never is. Parallelising a step that shares a cache passed locally and failed CI's first run because 27 `npx --yes` processes raced an empty npx cache. Point the tool at an empty cache (`npm_config_cache=<tmpdir>`), or a clean clone, before believing it. Root cause class: `warm-state-optimisation`.
5. **Run the cheap gates before you commit, not by failing the expensive ones.**
   `npm run verify:quick` (~7s: ui-copy, knip-exports ratchet, react-hooks ratchet, agent-guidance,
   `typecheck:full`) catches most of what a pre-commit or pre-push hook would, at 1/60th the cost. In one
   session three separate pushes died on gates in that list, each after a full 90-500s presubmit
   had already run. The hook is a backstop, not a discovery mechanism.
6. **Batch commits.** `.husky/pre-commit` runs lint-staged + knip + typecheck + scoped Vitest, and
   `pre-push` runs the whole presubmit (380-520s, over its own 300s budget because
   `test:changed-apps` falls back to the full suite whenever `src/shared/**` is touched). Ten small
   commits and five pushes is roughly an hour of gate time. Group related work into one commit.
7. **Never touch the checkout while a hook is running** — the hook reads the tree it is
   validating, so a concurrent edit produces a failure that has nothing to do with your change.
   That includes running Playwright (it shares the hook's dev server and CPU: a side e2e run made
   a drums smoke fail mid-push) and `git checkout` of another branch (refused only because the
   hook had already modified a file). Background the commit/push, read code if you must, and wait
   for the notification. When pushing a `.github/workflows/**` or cross-cutting change from a
   remote agent tool with a 10-minute command timeout (where pre-push full smoke takes ~11–13 min),
   run `git push` inside a detached `tmux` session so the hook finishes uninterrupted instead of
   killing the parent `git push` at 10 minutes.
8. **Verify a commit landed by checking `HEAD` moved**, not by the exit code of a backgrounded
   `git commit`. A rejected pre-commit hook still leaves files staged and can look like success.
9. **Scoped tests first** — touched-file Vitest/e2e, then one `presubmit`. Do not babysit unrelated dirty-tree failures.
10. **Check for parallel-agent ownership before starting** — in a shared / multi-worktree setup (a coordinator running parallel sessions, a `dev-integration` trunk, sibling `.claude/worktrees/*`), run `git worktree list`, `git branch -a`, and `git log dev-integration` **first**. If a branch is already checked out in another worktree or a fix already sits on the trunk, it is owned — do not duplicate it. Duplicating owned work (a bug fix, an audit, a PR conflict-resolve) is pure waste and can collide. Root cause class: `parallel-worktree-duplication`.
11. **A broken dev environment is a bug to fix, not to route around.** If a route freezes / errors / won't render for you, do not offload the verification to the user as "manual testing" — the same breakage hits them. Fix the dev-env issue (or spike a lighter repro path), then verify yourself. Handing a user a checklist of manual-verify tasks to work around your broken dev loop is a process failure. Root cause class: `verification-offloaded`.
12. **Own your dev-server port before trusting a local e2e run.** Playwright reuses an existing
    server (`reuseExistingServer: !CI`), so one left running from ANOTHER checkout silently serves
    its code instead of yours. One had been up since three weeks prior; several "verified" results
    in that session were measuring a different checkout.

    The port is now **per checkout** — the main worktree keeps 5173, every linked worktree derives
    its own from its path ([`scripts/labs-dev-port.mjs`](../scripts/labs-dev-port.mjs); override
    with `LABS_E2E_PORT`). So parallel sessions no longer collide by default. Two things still
    need checking: `node scripts/labs-dev-port.mjs` prints the port this checkout owns, and
    `lsof -nP -iTCP:<port> -sTCP:LISTEN` plus the owning process's cwd confirms it is yours before
    you believe a green run.

    **When a result looks too convenient, sabotage the source and re-run** — a test that still
    passes with the string it asserts deliberately broken is not testing your code. Root cause
    class: `stale-server-verification`.

13. **Fix duplicated invariants by searching the CONCEPT, not the expression.** The same off-by-one
    lived in five places; grepping `repeatCount + 1` found four, and the fifth said
    `* repeatCount` where it meant `* (repeatCount - 1)`. The user reported the same bug twice
    because of it. Grep every use of the symbol, then move the rule into one function so a sixth
    copy cannot appear. Root cause class: `duplicated-invariant`.
14. **A user-visible bug needs a test at the layer the user sees.** Unit tests were green while
    production stayed broken, because the bug lived in the renderer and the tests covered the
    parser. Reproduce in the browser at the reported URL before claiming a visual bug is fixed.

Root cause classes: `warm-state-optimisation` · `local-ci-gate-drift` (a blocking CI job with no presubmit counterpart — guarded by `src/shared/ciPresubmitParity.test.ts`) · `gate-discovered-by-failing` · `session-thrash` when the same bug class is rediscovered without a spike.
