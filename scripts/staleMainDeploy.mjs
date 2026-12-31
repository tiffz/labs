#!/usr/bin/env node
/**
 * Should CI/CD be started on main because main's head never deployed?
 *
 * dependabot-auto-merge.yml arms auto-merge with GITHUB_TOKEN, so a Dependabot merge is a push made
 * with that token, and GitHub starts no workflow for it: no tests on main, no deploy. Wrangler's
 * bump (#362) merged that way and sat undeployed. The other fix, a personal token for the merge,
 * needs a credential only the owner can make. `workflow_dispatch` is one of the events GITHUB_TOKEN
 * may start, so .github/workflows/deploy-stale-main.yml asks this script hourly and dispatches
 * ci.yml on main when it says so. The dispatched run is the full gate (no base ref, so every scope
 * step picks "full") and deploys only if it is green.
 *
 * Decisions:
 * - `deployed`  head is what Pages serves. Nothing to do.
 * - `wait`      a CI/CD run for head is queued or running. It will deploy or fail on its own.
 * - `watched`   the push run for head passed, so it deployed head and someone rolled the site back.
 * - `failed`    a run for head finished without deploying it. Write it down; never dispatch again for
 *               the same sha, or a red main loops every hour.
 * - `dispatch`  nothing has tried to deploy head. Start CI/CD.
 * A cancelled push run gets that one dispatch. A cancelled dispatched run is a failed one, because a
 * job that runs out of time ends `cancelled`.
 *
 * CLI: HEAD_SHA=... DEPLOYED_SHA=... RUNS_JSON='[{"event","status","conclusion"}]' node
 * scripts/staleMainDeploy.mjs → prints the decision, and appends `decision=` to $GITHUB_OUTPUT.
 * Unit tests: src/shared/staleMainDeploy.test.ts.
 */
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * @param {{ headSha: string, deployedSha: string | null, runs: Array<{ event: string, status: string, conclusion: string | null }> }} input
 *   `runs`: CI/CD runs whose head sha is `headSha`. `deployedSha`: null when no successful Pages
 *   deployment was found, which must never read as "deployed".
 */
export function staleMainDecision({ headSha, deployedSha, runs }) {
  if (!headSha) throw new Error('staleMainDecision: headSha is required');
  if (deployedSha !== null && deployedSha === headSha) return 'deployed';
  if (runs.some((r) => r.status !== 'completed')) return 'wait';
  const push = runs.filter((r) => r.event === 'push' && r.conclusion !== 'cancelled');
  if (push.some((r) => r.conclusion === 'success')) return 'watched';
  if (push.length > 0 || runs.some((r) => r.event === 'workflow_dispatch')) return 'failed';
  return 'dispatch';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const decision = staleMainDecision({
    headSha: process.env.HEAD_SHA ?? '',
    deployedSha: process.env.DEPLOYED_SHA ? process.env.DEPLOYED_SHA : null,
    runs: JSON.parse(process.env.RUNS_JSON || '[]'),
  });
  console.log(decision);
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(process.env.GITHUB_OUTPUT, `decision=${decision}\n`);
}
