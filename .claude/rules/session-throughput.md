<!-- AUTO-GENERATED from .agents/rules/session-throughput.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

> Spike first, run cheap gates early, and prove which code and machine a result came from

# Session throughput

1. **Spike before you edit.** One script or test that could prove the theory wrong. Measure CSS and
   layout; do not predict them.
2. **Run `npm run verify:quick` before you commit.** Group related work into one commit: each commit
   and push runs the hooks.
3. **Leave the checkout alone while a hook runs.** Run commits and pushes in the background, then
   check that `HEAD` or the remote sha moved. An exit code can lie.
4. **Know which code a result came from.** Playwright reuses a running server, so before you trust a
   local e2e pass, confirm the one on `node scripts/labs-dev-port.mjs`'s port serves this checkout.
5. **Check who owns the work first:** `git worktree list`, open PRs, other sessions.
6. **Fix a broken dev setup; do not hand the check to the user.**
7. **Resolve a control before you call something down.** An empty answer from a host means nothing
   until a host you know is up answers.
8. **Fix a repeated rule everywhere.** Search the idea, not the expression, then move it into one
   function.
9. **Test a user-visible bug where the user sees it.** Reproduce it in the browser first.
10. **Test caching and concurrency changes cold:** empty cache, clean clone.
11. **Second time you hit a root cause, show it is the cause, then codify it** as a test, hook or script before prose.

Recipes and the incidents behind each: [`docs/SESSION_THROUGHPUT.md`](../../docs/SESSION_THROUGHPUT.md).
