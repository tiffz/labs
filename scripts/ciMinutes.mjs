#!/usr/bin/env node
/**
 * Runner minutes used, by workflow and per merged pull request.
 *
 *   npm run report:ci-minutes                       # last 7 days
 *   npm run report:ci-minutes -- --days 30
 *   npm run report:ci-minutes -- --fail-over 200    # weekly-engineering-health.yml
 *
 * Counts the way GitHub's billing page does: each job rounds up to a whole minute, and re-run
 * attempts count. The dollars are list price; a public repo pays none of it.
 *
 * The limit is per merged pull request: a flat total only says it was a busy week.
 *
 * Exit 1 = measured and over the limit. Exit 2 = could not measure. One unreadable run is exit 2 too: a
 * partial total would read as a good week. Unit tests: src/shared/ciCost.test.ts.
 */
import { fileURLToPath } from 'node:url';
import { ghGet, ghGetAll, listRuns } from './lib/listRuns.mjs';

/** docs.github.com, "GitHub Actions billing": Linux 2-core, checked 2026-12-18. */
const LIST_PRICE_PER_MINUTE = 0.006;

/** Fewer merges count as this many: nightly runs cost the same in a week that merged one or none. */
const MIN_MERGED = 5;

export const minutesPerMerge = (total, merged) => total / Math.max(merged, MIN_MERGED);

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

export function formatReport({ rows, days, merged, limit }) {
  const total = rows.reduce((sum, r) => sum + r.minutes, 0);
  const share = (n) => (total === 0 ? '0%' : `${Math.round((100 * n) / total)}%`);
  const each = minutesPerMerge(total, merged);
  return [
    `**${Math.round(each)} runner minutes per merged pull request**${limit === null ? '' : ` (limit ${limit})`}: ` +
      `${merged} merged in ${days} days${merged < MIN_MERGED ? `, counted as ${MIN_MERGED}` : ''}. ` +
      `${total} minutes in all, $${(total * LIST_PRICE_PER_MINUTE).toFixed(2)} at list price, free while this repo is public.`,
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

/**
 * Each run with its jobs, every attempt included. A job is also a check run on its commit, so one
 * request per commit covers all its runs. One per run needs over 1,000 in a busy week, and the
 * workflow token allows about 1,000 an hour.
 */
export async function withJobs(runs, { get } = {}) {
  // A skipped run used no runner.
  const shas = [...new Set(runs.filter((r) => r.conclusion !== 'skipped').map((r) => r.headSha))];
  const bySuite = new Map();
  await mapLimit(shas, 6, async (sha) => {
    const path = `repos/{owner}/{repo}/commits/${sha}/check-runs?filter=all`;
    for (const check of await ghGetAll(path, 'check_runs', { get })) {
      const { id } = check.check_suite;
      if (!bySuite.has(id)) bySuite.set(id, []);
      bySuite.get(id).push(check);
    }
  });
  return mapLimit(runs, 6, async (run) => {
    let jobs = run.conclusion === 'skipped' ? [] : bySuite.get(run.checkSuiteId);
    // No checks may mean no jobs, or checks GitHub no longer lists. Ask rather than count 0.
    jobs ??= await ghGetAll(`repos/{owner}/{repo}/actions/runs/${run.databaseId}/jobs?filter=all`, 'jobs', { get });
    return { name: run.workflowName, event: run.event, jobs };
  });
}

/** The report for the `days` before `until`, and whether it is over `limit` (null for no limit). */
export async function measure({ days, until, limit, get = ghGet }) {
  const since = until - days * 86_400_000;
  const at = (ms) => `${new Date(ms).toISOString().slice(0, 19)}Z`;
  const found = await get(
    `search/issues?per_page=1&q=repo:{owner}/{repo}+is:pr+merged:${at(since)}..${at(until)}`,
  );
  if (found.incomplete_results) throw new Error('GitHub counted only some of the merged pull requests');
  const merged = found.total_count;
  const rows = minutesByWorkflow(await withJobs(await listRuns(since, until, { get }), { get }));
  const total = rows.reduce((sum, r) => sum + r.minutes, 0);
  return {
    report: formatReport({ rows, days, merged, limit }),
    over: limit !== null && minutesPerMerge(total, merged) > limit,
  };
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
  const limit = option('--fail-over');
  try {
    const { report, over } = await measure({ days, until: Date.now(), limit });
    console.log(report);
    if (over) process.exitCode = 1;
  } catch (error) {
    console.error(`ci-minutes: could not measure. ${error.message}`);
    process.exit(2);
  }
}
