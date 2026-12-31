# Pull request workflow (solo developer)

Labs has **no human code review**. PRs exist for: (1) **CI gate**, (2) **audit trail** (squash commit), (3) **scoped rollback**. Bots are optional signal; **green CI + local presubmit** is the merge bar.

Canonical merge: **squash** into `main`, **delete branch** after merge.

### Long-lived branches must resync after a squash promotion

Squash + delete is correct for a short-lived feature branch. **`dev-integration` is not deleted**,
and that combination has a trap: a squash puts all the content on `main` as one new commit while
none of the branch's commits become ancestors. The branch and `main` then hold the same changes via
different commits, so the _next_ PR from `dev-integration` conflicts with itself — and it surfaces
as a mysterious `CONFLICTING` / `DIRTY` state on a PR whose CI is green, long after the promotion
that caused it.

**Immediately after squash-promoting `dev-integration` to `main`:**

```bash
git fetch origin
git merge origin/main            # resolve to OURS: main holds an older snapshot of this branch
```

Resolve to `--ours` — but **typecheck before pushing**. Git resolves by region, not meaning: after
#151 it silently auto-merged `PerformancesScreen.tsx` into _two_ declarations of `originalById`
(the branch's newer version plus main's pre-fix one) with no conflict marker. That was a compile
error rather than a silent wrong value, but only because TypeScript caught what git did not.

**Policy: keep squashing.** A merge commit per promotion would avoid the resync, but it drags
every intermediate commit onto `main` — 60+ of them for a single promotion, most of which are
"fix the thing I broke two commits ago". `main` stays readable as one line per shipped change,
which is what you want when bisecting a regression or writing a changelog. The resync is
mechanical and takes a minute; a permanently noisy history does not go away.

## When to open a PR vs push to `main`

| Situation                              | Prefer                                                                |
| -------------------------------------- | --------------------------------------------------------------------- |
| Feature, refactor, multi-file, full CI | **PR**                                                                |
| Agent batch / roadmap slices           | **PR per slice** — § Splitting large work                             |
| Visual/audio baseline updates          | **PR**, reviewed per skill `labs-visual-regression` § Approval policy |
| Hotfix for broken `main`               | Branch + PR; [ROLLBACK.md](ROLLBACK.md) if already deployed           |

Default for agents: **branch → PR → merge**. GitHub refuses a direct push to `main`.

## Branch naming

`refactor/|fix/|feat/|docs/|chore/<short-topic>` — one logical change; prefer ≤ ~400 lines when splitting is easy (§ Splitting large work).

## End-to-end loop

```mermaid
flowchart LR
  A[Branch from main] --> B[Implement]
  B --> C["npm run presubmit"]
  C --> D[Push + open PR]
  D --> E[Arm auto-merge]
  E --> F[Background CI watch]
  F --> G{Green?}
  G -->|yes| H[Squash merges]
  G -->|no| B
```

### 1. Branch

```bash
git fetch origin && git checkout main && git pull
git checkout -b feat/my-topic
```

### 2. Presubmit (before every merge-intended push)

```bash
npm run presubmit
```

Matches Husky pre-commit. CI also runs e2e smoke/build — see `.github/workflows/ci.yml`.

### 3. Push and open PR

```bash
git push -u origin HEAD
gh pr create --title "Short imperative title" --body "$(cat <<'EOF'
## Summary
- …

## Test plan
- [x] `npm run presubmit`
EOF
)"
```

Use [`.github/pull_request_template.md`](../.github/pull_request_template.md). Summary + Test plan are enough for solo work.

### 4. Auto-merge + CI without blocking

**Default agent flow** (do not idle on CI): rule [`.agents/rules/shipping.md`](../.agents/rules/shipping.md).

```bash
gh pr merge <n> --auto --squash --delete-branch
npm run ci:watch -- <n>   # background; notify on FAIL only
# "Armed" is not "shipped": look for "merged": true, then a deploy of that sha
gh api repos/{owner}/{repo}/pulls/<n> --jq '.merged, .merge_commit_sha'
gh api repos/{owner}/{repo}/deployments --jq '.[0].sha'
```

**Before you arm it, look for a pull request that edits the same files.** CI tests yours against the
`main` of that moment and never again. Two that each pass can break `main` together, with no git
conflict to stop them ([record](ci-failures/two-merges-crossed.json)). If this prints one, let it land
first, then merge `main` into yours and push:

```bash
gh pr list --json number,files --jq '.[] | "\(.number) \(.files[].path)"' | grep -vE "^<n> " | grep -Ff <(git diff --name-only origin/main...)
```

Presubmit is the real gate; CI is the safety net. On failure: `npm run report:ci-failure -- <run-id>`, fix in PR scope, push, restart watch. Foreground babysit only when user asked to merge now, hotfix for broken `main`, or last action of the session — skill **`labs-babysit-pr`**.

**Branch protection makes auto-merge real:** `main` requires the `checks`, `build`, `vitest`, and `e2e` status checks (classic protection, `enforce_admins: true`), so `--auto` genuinely waits for green instead of merging instantly. If CI job names change in `ci.yml`, update the required contexts:

```bash
gh api repos/tiffz/labs/branches/main/protection --jq .required_status_checks.contexts
```

**One-time repo settings** (admin): `gh api repos/tiffz/labs -X PATCH -f allow_auto_merge=true`; required checks via `PUT repos/tiffz/labs/branches/main/protection`.

| Do locally before push | Defer to CI                   |
| ---------------------- | ----------------------------- |
| `npm run presubmit`    | Full Vitest, e2e smoke, build |

Honest limits: background watchers are session-scoped; auto-merge still lands green PRs after the session ends. Never claim merged/green without observing it. Reliability notes: [`CI_RELIABILITY.md`](CI_RELIABILITY.md).

### 5. Merge bar (solo)

| Block merge                            | Not a blocker                                 |
| -------------------------------------- | --------------------------------------------- |
| Required CI failed                     | CodeRabbit rate limit / no human review       |
| Presubmit not run on HEAD              | Style nits with no CI impact (fix if trivial) |
| Unreviewed visual/audio snapshot diffs | Empty human review                            |

Never weaken CI, skip hooks, or `--no-verify` to merge. Agents merge by default once this bar is met; [`AGENTS.md`](../AGENTS.md) § Ask first lists the exceptions.

Stacked PRs: merge foundation first; rebase/merge `main` into downstream before next. Rapid merges cancel superseded CI runs — check the **latest** run on `main`.

## Splitting large work

Post the split in one message (a title each, a diagram when there are several), then do it. Base each
pull request on `main`; stack only when one truly needs another. Before you move anything, save the
uncommitted work. Stage new files first: `git stash create` leaves out untracked ones.

```bash
SHA=$(git stash create "pre-split")
[ -n "$SHA" ] && git update-ref "refs/backup/pre-split-$(date +%s)" "$SHA"
```

- Stage named files or hunks, never `git add .` or `-A`. Never throw away work: no `reset --hard`,
  `clean`, branch deletion or history rewrite without a clear yes.
- Run `npm run presubmit` on each slice that has code.
- At the end, list the pull requests and what is left on the first branch. Keep the backup ref.

Feature trains that touch CI + multiple apps + e2e: infra slice → app slice(s) → baselines slice. Merge sequentially (green CI each). Set `LABS_FULL_E2E_PUSH=1` to run the full cross-app e2e smoke on push via Husky.

## Agent + user conventions

| Action                          | Default                                                                       |
| ------------------------------- | ----------------------------------------------------------------------------- |
| Commit / push / open PR / merge | Do it once presubmit is green ([`AGENTS.md`](../AGENTS.md) § Ship by default) |
| Force-push `main`               | Never without explicit request                                                |

## Related

- [`CI_RELIABILITY.md`](CI_RELIABILITY.md) · [`REGRESSION_WORKFLOW.md`](REGRESSION_WORKFLOW.md) · [`ROLLBACK.md`](ROLLBACK.md)
- Skill: `labs-babysit-pr`
