#!/usr/bin/env node
/**
 * CI health baseline: success rate and median duration for CI/CD workflow runs, and the files that
 * keep needing fixes. Requires `gh` CLI authenticated to the repo, and full git history.
 *
 * Exit 2 = could not measure, never a low score: on 2026-10-05 a 502 from the runs API was reported
 * as poor health for a week nobody had read.
 *
 * Usage:
 *   node scripts/ci-health-report.mjs [--days 30] [--workflow ci.yml]
 *   npm run report:ci-health
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatRepeatFailures, readFailedSpecs } from './lib/ciFailureSpecs.mjs';
import { formatFixClusters, recentFixClusters } from './lib/fixClusters.mjs';
import { listRuns } from './lib/listRuns.mjs';

function durationMs(run) {
  return new Date(run.updatedAt) - new Date(run.createdAt);
}

function rateStats(runs) {
  const success = runs.filter((r) => r.conclusion === 'success');
  const failure = runs.filter((r) => r.conclusion === 'failure');
  const pct = runs.length ? (success.length / runs.length) * 100 : null;
  return {
    total: runs.length,
    success: success.length,
    failure: failure.length,
    pct,
    label: pct === null ? 'n/a' : `${pct.toFixed(1)}%`,
  };
}

/**
 * Pure summary of CI runs separating `main` stability from PR development iterations
 * (which include legitimate in-PR catches and first-push Linux visual baseline diffs).
 */
export function summarizeCiRuns(runs) {
  const completed = runs.filter((r) => r.status === 'completed');
  const cancelled = completed.filter((r) => r.conclusion === 'cancelled');
  const actionable = completed.filter((r) => r.conclusion !== 'cancelled');
  const mainRuns = actionable.filter((r) => r.event !== 'pull_request' && r.headBranch === 'main');
  const prRuns = actionable.filter((r) => r.event === 'pull_request');
  const durations = actionable.map(durationMs).sort((a, b) => a - b);
  const medianMs = durations.length ? durations[Math.floor(durations.length / 2)] : 0;
  return {
    completed,
    cancelled,
    actionable,
    overall: rateStats(actionable),
    main: rateStats(mainRuns),
    pullRequests: rateStats(prRuns),
    failures: actionable.filter((r) => r.conclusion === 'failure'),
    medianMs,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const days = Number(args.find((_, i, a) => a[i - 1] === '--days') ?? 30);
  const workflowFile = args.find((_, i, a) => a[i - 1] === '--workflow') ?? 'ci.yml';

  if (!existsSync(fileURLToPath(new URL(`../.github/workflows/${workflowFile}`, import.meta.url)))) {
    console.error(`ci-health-report: no result. There is no .github/workflows/${workflowFile}`);
    process.exit(2);
  }

  const now = Date.now();
  let runs;
  try {
    runs = (await listRuns(now - days * 86_400_000, now)).filter(
      (r) => r.path === `.github/workflows/${workflowFile}`,
    );
  } catch (err) {
    console.error(`ci-health-report: no result. ${err.message}`);
    process.exit(2);
  }

  const stats = summarizeCiRuns(runs);

  console.log(`# CI health report (${workflowFile}, last ${days} days)\n`);
  console.log(`| Metric | Value |`);
  console.log(`| --- | --- |`);
  console.log(`| Total completed runs | ${stats.completed.length} |`);
  console.log(`| Cancelled (exclude from rate) | ${stats.cancelled.length} |`);
  console.log(`| Actionable runs | ${stats.actionable.length} |`);
  console.log(`| **Main branch (push + dispatch)** | **${stats.main.success} / ${stats.main.total} (${stats.main.label})** |`);
  console.log(
    `| Pull requests (incl. in-PR catches & visual diffs) | ${stats.pullRequests.success} / ${stats.pullRequests.total} (${stats.pullRequests.label}) |`,
  );
  console.log(`| Overall success rate (excl. cancelled) | ${stats.overall.label} |`);
  console.log(`| Median duration (actionable) | ${(stats.medianMs / 60_000).toFixed(1)} min |`);
  console.log('');

  if (stats.failures.length > 0) {
    console.log('## Recent failures (up to 10)\n');
    for (const run of stats.failures.slice(0, 10)) {
      console.log(`- run ${run.databaseId} (${run.headBranch}, ${run.event}) — ${run.createdAt.slice(0, 10)}`);
      console.log(`  Triage: node scripts/ci-failure-summary.mjs ${run.databaseId}`);
    }
  }

  /** Enough to see a repeat, few enough that the weekly job stays quick. */
  const MAX_RUNS_READ = 25;

  if (stats.failures.length > 0) {
    const { read, unreadable } = await readFailedSpecs(stats.failures.slice(0, MAX_RUNS_READ));
    console.log('\n## Tests that failed in more than one run\n');
    console.log(formatRepeatFailures(read));
    console.log(`\nRead the logs of ${read.length} of ${stats.failures.length} failed run(s).`);
    for (const { runId, reason } of unreadable) console.log(`- run ${runId}: logs not read (${reason})`);
  }

  console.log('\nTarget: >90% main success rate (excl. cancelled). See docs/ENGINEERING_HEALTH.md');

  console.log('\n## Files that keep needing fixes\n');
  try {
    console.log(formatFixClusters(recentFixClusters(days)));
  } catch (err) {
    console.log(`Not measured: ${err.message}`);
    process.exitCode = 2;
  }
}
