<!-- AUTO-GENERATED from .agents/rules/shipping.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

> How to verify, ship and close out a change

# Shipping

Land it by default ([`AGENTS.md`](../../AGENTS.md) § Ship by default). A bad deploy is cheap to revert;
lost user data is not. Only § Ask first there needs a human: a big diff or a `protected` app does not.
An unattended loop keeps its own merge limits ([`AGENT_LOOPS.md`](../../docs/AGENT_LOOPS.md)).

## Verify

- Before you edit, run one script or test that could prove your theory wrong. Measure CSS and layout; do
  not predict them.
- Run the claim: a test that fails on the old code, a browser check, or a measurement. Reproduce a
  visible bug in the browser first. Say how you know, and mark what you did not observe as provisional.
- **Sync, merge, tombstones, delete paths, Drive or Dexie schemas:** write a characterization test and
  see it fail on the old code. If the change spans more than one of these, have `labs-review-qa` test it (skill `labs-review`).
- Check that the server you test serves this checkout (`node scripts/labs-dev-port.mjs` prints its
  port). Test caching and concurrency cold. A host is down only if one you know is up still
  answers. Fix a broken dev setup; do not hand the check to the user.
- Found a wrong rule in the code? Search for the idea, not the expression, and move it into one function.
- Reviewers advise. Check each finding against the code, fix real defects, note what you defer.
- Never weaken guardrails or CI, least of all for a `protected` app
  ([tiers](../../docs/app-quality-tiers.json)). `experimental` apps need only light tests.

## Gate

- `npm run verify:quick` before you commit; `npm run presubmit` green before you call it done. Add
  `npm run verify:layout` for layout or CSS. For app shells, providers, routes or entry HTML, also hard
  refresh each affected page: hot reload hides faults. CI runs every browser test only for cross-app changes.
- No ESLint warnings in files you touched.
- Run one heavy gate at a time, in the background, and leave the checkout alone while a hook runs. Then
  check that `HEAD` or the remote sha moved: an exit code can lie.
- Read a failure before you rerun. The same failure twice needs a cause, and so does a test that passes
  on retry ([`testing.md`](testing.md)).
- Never skip a git hook unless the owner says so in chat.

## Merge

1. First check who owns the work: `git worktree list`, open pull requests, other sessions. Cut each
   branch from fresh `origin/main`, never from the last branch.
2. Turn on squash auto-merge, watch CI in the background (`npm run ci:watch -- <n>`), and keep working.
3. On failure run `npm run report:ci-failure -- <run-id>` and fix it in the pull request.
4. "Armed" is not "shipped". Before you say it is live, see `MERGED` and a deploy of that sha.
5. After a long-lived branch is squash-merged, merge `origin/main` back into it at once.

Commands: [`PR_WORKFLOW.md`](../../docs/PR_WORKFLOW.md).

## Close out

After two or more bugs, several subsystems, 30 minutes of friction, or a request for process feedback,
deliver the retrospective from skill `labs-session-retrospective`; do not just offer it. Codify a lesson
when the user asks or the same proven cause comes up twice: a test or script before prose.
