<!-- AUTO-GENERATED from .agents/rules/ci-background-watch.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

> Default to non-blocking, background CI/CD after push — keep working, fix on failure

# CI/CD is non-blocking by default

After a push/PR, do not sit idle watching CI (~8–15 min). Default flow:

1. **Arm auto-merge:** `gh pr merge <n> --auto --squash --delete-branch`. Branch protection on `main` requires `checks`, `build`, `vitest`, and `e2e`, so auto-merge waits for green.
2. **Background-watch failures only:** start `npm run ci:watch -- <n>` in the background (watch for `^CI_WATCH: (FAIL|TIMEOUT|ERROR)`).
3. **Continue the next unit of work** — never block waiting on the watcher or re-poll CI in chat.
4. **Resync long-lived trunks immediately on merge:** after a squash promotion of a long-lived branch (e.g. `dev-integration`), run `git fetch origin main && git merge origin/main` right away (not at the next push; procedure and `--ours` caveat in [`docs/PR_WORKFLOW.md`](../../docs/PR_WORKFLOW.md) § Long-lived branches must resync). Root cause: `squash-resync-deferred`.
5. **Cut every branch from `origin/main`**, never from the branch you just pushed (`git fetch origin && git checkout -B <name> origin/main`), or squash-merging the first branch turns the next PR `DIRTY`.
6. **"Armed for auto-merge" is not "shipped".** Before telling the user a fix is ready to test, confirm `MERGED` and a live deploy for that sha:

   ```bash
   gh pr view <n> --json state,mergeStateStatus
   gh api repos/{owner}/{repo}/deployments --jq '.[0].sha[0:8]'
   ```

   Root cause: `reported-unshipped`.

On FAIL: run `npm run report:ci-failure -- <run-id>`, use skill [`labs-ci-failure`](../skills/labs-ci-failure/SKILL.md) if unexplained, fix in PR scope (never weaken CI or `--no-verify`), use [`labs-visual-judge`](../skills/labs-visual-judge/SKILL.md) for visual diffs, and merge latest `main` first for suspected flakes ([`docs/FLAKY_TESTS.md`](../../docs/FLAKY_TESTS.md)).

Full flow, sync babysit cases, and handoff limits: [`docs/PR_WORKFLOW.md`](../../docs/PR_WORKFLOW.md) § 4 and skill [`labs-babysit-pr`](../skills/labs-babysit-pr/SKILL.md). Root cause: `ci-blocking-idle`.
