#!/usr/bin/env node
/**
 * Runner minutes used, by workflow, against a weekly budget.
 *
 *   npm run report:ci-minutes                       # last 7 days
 *   npm run report:ci-minutes -- --days 30
 *   npm run report:ci-minutes -- --fail-over 3500   # weekly-engineering-health.yml
 *
 * Counts the way GitHub's billing page does: each job rounds up to a whole minute, and re-run
 * attempts count. The dollars are list price; a public repo pays none of it.
 *
 * Exit 1 = measured and over budget. Exit 2 = could not measure. One unreadable run is exit 2 too: a
 * partial total would read as a good week. Unit tests: src/shared/ciCost.test.ts.
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { githubGetAll } from './lib/githubGet.mjs';

/** docs.github.com, "GitHub Actions billing": Linux 2-core, checked 2026-12-18. */
const LIST_PRICE_PER_MINUTE = 0.006;

export function jobMinutes(job) {
  if (job.conclusion === 'skipped' || !job.started_at || !job.completed_at) return 0;
  const seconds = (new Date(job.completed_at) - new Date(job.started_at)) / 1000;
  return seconds > 0 ? Math.ceil(seconds / 60) : 0;
}

/** `[{ workflow, runs, minutes }]`, largest first. Dependabot's own runs each have a unique name. */
export function minutesByWorkflow(runs) {
  const rows = new Map();
  for (const run of runs) {
    const workflow = run.event === 'dynamic' ? 'Dependabot updates' : run.name;
    const row = rows.get(workflow) ?? { workflow, runs: 0, minutes: 0 };
    row.runs += 1;
    row.minutes += run.jobs.reduce((sum, job) => sum + jobMinutes(job), 0);
    rows.set(workflow, row);
  }
  return [...rows.values()].sort((a, b) => b.minutes - a.minutes);
}

export function formatReport({ rows, days, budget }) {
  const total = rows.reduce((sum, r) => sum + r.minutes, 0);
  const share = (n) => (total === 0 ? '0%' : `${Math.round((100 * n) / total)}%`);
  return [
    `**${total} runner minutes in ${days} days**${budget === null ? '' : ` (budget ${budget})`}, ` +
      `$${(total * LIST_PRICE_PER_MINUTE).toFixed(2)} at list price, free while this repo is public.`,
    '',
    '| Workflow | Runs | Minutes | Share |',
    '| --- | --- | --- | --- |',
    ...rows.map((r) => `| ${r.workflow} | ${r.runs} | ${r.minutes} | ${share(r.minutes)} |`),
  ].join('\n');
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next;
      next += 1;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: limit }, worker));
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const option = (name) => {
    const i = process.argv.indexOf(name);
    if (i === -1) return null;
    const value = Number(process.argv[i + 1]);
    if (!(value > 0)) {
      console.error(`ci-minutes: ${name} needs a positive number`);
      process.exit(2);
    }
    return value;
  };
  const days = option('--days') ?? 7;
  const budget = option('--fail-over');
  try {
    const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8' }).trim();
    const token = process.env.GH_TOKEN || gh('auth', 'token');
    const repo =
      process.env.GITHUB_REPOSITORY || gh('repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner');
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
    const runs = await githubGetAll(`repos/${repo}/actions/runs?created=%3E%3D${since}`, 'workflow_runs', { token });
    const withJobs = await mapLimit(runs, 6, async (run) => ({
      name: run.name,
      event: run.event,
      jobs: await githubGetAll(`repos/${repo}/actions/runs/${run.id}/jobs?filter=all`, 'jobs', { token }),
    }));
    const rows = minutesByWorkflow(withJobs);
    console.log(formatReport({ rows, days, budget }));
    const total = rows.reduce((sum, r) => sum + r.minutes, 0);
    if (budget !== null && total > budget) process.exitCode = 1;
  } catch (error) {
    console.error(`ci-minutes: could not measure. ${error.message}`);
    process.exit(2);
  }
}
