#!/usr/bin/env node
/**
 * CI health baseline — success rate and median duration for CI/CD workflow runs.
 * Requires `gh` CLI authenticated to the repo.
 *
 * Usage:
 *   node scripts/ci-health-report.mjs [--days 30] [--workflow ci.yml]
 *   npm run report:ci-health
 */
import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatRepeatFailures, readFailedSpecs } from './lib/ciFailureSpecs.mjs';

/**
 * Exit code for "could not measure". Distinct from 1 ("measured, and below the gate") so the weekly
 * workflow never files a "CI success rate below 90%" issue for a GitHub outage. On 2026-10-05 the
 * runs API returned HTTP 502, this script exited 1, and the workflow reported low CI health for a
 * week whose health it never read.
 */
const EXIT_UNMEASURED = 2;

/** Minimum actionable runs before a percentage gate means anything. */
export const MIN_RUNS_FOR_RATE_GATE = 20;

/** 5xx and network failures are worth a retry; auth and 4xx are not. */
function isTransientGhError(msg) {
  return /HTTP 5\d\d|ECONNRESET|ETIMEDOUT|EAI_AGAIN|timed out|connection reset/i.test(msg);
}

function ghJson(cmd, attempts = 4) {
  for (let attempt = 1; ; attempt++) {
    try {
      return JSON.parse(execSync(cmd, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }));
    } catch (e) {
      const msg = e.stderr?.toString?.() || e.message;
      if (attempt < attempts && isTransientGhError(msg)) {
        const waitS = 5 * 2 ** (attempt - 1);
        console.error(`ci-health-report: gh failed (attempt ${attempt}/${attempts}), retrying in ${waitS}s — ${msg.trim()}`);
        execSync(`sleep ${waitS}`);
        continue;
      }
      console.error(`ci-health-report: could not read CI runs — ${msg.trim()}`);
      console.error('This is a measurement failure, not a health result. Install and auth gh: https://cli.github.com/');
      process.exit(EXIT_UNMEASURED);
    }
  }
}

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
  const failBelow = Number(args.find((_, i, a) => a[i - 1] === '--fail-below') ?? NaN);

  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const runs = ghJson(
    `gh run list --workflow=${workflowFile} --limit 200 --json databaseId,conclusion,status,createdAt,updatedAt,event,headBranch`
  ).filter((r) => r.createdAt >= since);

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

  const gated = stats.main.total >= MIN_RUNS_FOR_RATE_GATE ? stats.main : stats.overall;
  const gatedLabel = stats.main.total >= MIN_RUNS_FOR_RATE_GATE ? 'main' : 'overall';

  if (Number.isFinite(failBelow) && gated.total > 0 && gated.total < MIN_RUNS_FOR_RATE_GATE) {
    console.log(
      `\nci-health-report: ${gated.total} actionable run(s) is too few for a percentage gate ` +
        `(need ${MIN_RUNS_FOR_RATE_GATE}). Rate ${gated.label} reported, not enforced.`,
    );
    if (stats.failures.length > 0) {
      console.log(
        `ci-health-report: ${stats.failures.length} failure(s) in the window — triage them individually ` +
          `with \`npm run report:ci-failure -- <run-id>\`, above.`,
      );
    }
  } else if (Number.isFinite(failBelow) && gated.pct !== null) {
    if (gated.pct < failBelow) {
      console.error(`\nci-health-report: ${gatedLabel} success rate ${gated.label} is below ${failBelow}% gate`);
      process.exit(1);
    }
  }
}
