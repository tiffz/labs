#!/usr/bin/env node
/**
 * Classify a GitHub Actions run failure by step name, then say for each failed browser test whether
 * it also failed in other recent runs. That answers "is this my change?" before anyone debugs.
 *
 * Usage:
 *   node scripts/ci-failure-summary.mjs <run-id>
 *   npm run report:ci-failure -- <run-id>
 */
import { execFileSync } from 'node:child_process';
import { CAUSES_DIR, explainRun, loadKnownCauses } from './lib/ciCauses.mjs';
import {
  groupRepeatFailures,
  readFailedSpecs,
  readJobLog,
} from './lib/ciFailureSpecs.mjs';

const runId = process.argv[2];
if (!runId || !/^\d+$/.test(runId)) {
  console.error('Usage: node scripts/ci-failure-summary.mjs <numeric-run-id>');
  process.exit(1);
}

function ghJson(args) {
  return JSON.parse(execFileSync('gh', args, { encoding: 'utf8' }));
}

const jobs = ghJson(['run', 'view', runId, '--json', 'jobs', '-q', '.jobs']);
const run = ghJson([
  'run',
  'view',
  runId,
  '--json',
  'conclusion,status,url,headBranch,event,createdAt',
]);

console.log(`# CI failure summary — run ${runId}\n`);
console.log(`URL: ${run.url}`);
console.log(
  `Branch: ${run.headBranch} · Event: ${run.event} · Conclusion: ${run.conclusion}\n`
);

const BUCKETS = [
  { label: 'import-boundaries', re: /import boundaries/i },
  { label: 'lint', re: /^Run linter$|eslint/i },
  { label: 'typecheck', re: /typecheck/i },
  { label: 'knip', re: /knip|dead code/i },
  { label: 'vitest', re: /Run tests|vitest/i },
  { label: 'e2e', re: /e2e|playwright|smoke/i },
  { label: 'build', re: /Build project|vite build/i },
  { label: 'deploy', re: /Deploy|Pages/i },
  { label: 'visual', re: /visual regression/i },
  {
    label: 'docs-check',
    re: /doc link|agent doc|ui copy|css important|workflow guard/i,
  },
  // Dependency install. Named explicitly because it is NOT a test failure and must not be
  // triaged as one: it kills every job before anything runs, so the run looks catastrophic while
  // the cause is a single unsatisfiable version range.
  { label: 'install', re: /setup project|install dependencies|npm ci/i },
];

/**
 * Pull the real reason out of a failed install step.
 *
 * Step names alone cannot distinguish "npm could not resolve a peer range" from any other setup
 * problem, and the difference decides the whole triage path. Issue #178 ("CI success rate below
 * 90%") sat open sending people to flake triage while all five failures were one peer conflict —
 * @react-three/fiber capping React below 19.3 — visible only in the log.
 */
async function describeInstallFailure(jobId) {
  let log = '';
  try {
    log = await readJobLog(jobId);
  } catch {
    return null;
  }
  if (!/ERESOLVE/.test(log)) {
    const generic = log.match(/npm error .*/g);
    return generic ? generic.slice(0, 4).join('\n') : null;
  }
  const lines = log.split('\n').map((l) => l.replace(/^\S+\s/, ''));
  const start = lines.findIndex((l) => /ERESOLVE could not resolve/.test(l));
  const detail = lines
    .slice(start, start + 40)
    .filter((l) => l.startsWith('npm error'));
  const found = detail.find((l) => /^npm error Found:/.test(l));
  /*
   * Anchor on "Could not resolve dependency:". The peer lines ABOVE it are the ranges that are
   * satisfied, printed as context — reporting one of those names an innocent package and sends
   * the reader to the wrong dependency entirely.
   */
  const conflictAt = detail.findIndex((l) =>
    /Could not resolve dependency:/.test(l)
  );
  const peer =
    conflictAt >= 0
      ? detail.slice(conflictAt + 1).find((l) => /peer .* from /.test(l))
      : undefined;
  return [
    'Dependency RESOLUTION failure — not a flaky test.',
    found ? `  ${found.replace('npm error ', '')}` : null,
    peer ? `  ${peer.replace('npm error ', '')}` : null,
    '  Fix: hold the bumped package at a version the peer range allows, or upgrade the',
    '  package that declares the peer. Do NOT use --legacy-peer-deps: it turns an install',
    '  error into a runtime one.',
  ]
    .filter(Boolean)
    .join('\n');
}

const failedJobs = jobs.filter((j) => j.conclusion === 'failure');
const bucketsSeen = new Set();
let installJobId = null;

for (const job of jobs) {
  console.log(`## Job: ${job.name} (${job.conclusion})\n`);
  const steps = job.steps ?? [];
  const failed = steps.filter((s) => s.conclusion === 'failure');
  if (failed.length === 0) {
    console.log('No failed steps in this job.\n');
    continue;
  }
  for (const step of failed) {
    const bucket = BUCKETS.find((b) => b.re.test(step.name))?.label ?? 'other';
    bucketsSeen.add(bucket);
    if (bucket === 'install' && installJobId == null)
      installJobId = job.databaseId ?? job.id;
    console.log(`- **${bucket}**: ${step.name}`);
  }
  console.log('');
}

// Every job failing at install reads as a catastrophic run but is one unsatisfiable range. Say so
// before the reader opens the flake playbook.
if (
  installJobId != null &&
  bucketsSeen.size === 1 &&
  bucketsSeen.has('install')
) {
  console.log('## Root cause\n');
  console.log(
    `All ${failedJobs.length} failed job(s) died during dependency install, before any test ran.\n`
  );
  const detail = await describeInstallFailure(installJobId);
  console.log(
    detail ??
      'Could not read the install log; open the job and look for `npm error`.'
  );
  console.log('');
}

/** This run's failures, when the comparison below already read them. */
let thisRunRead;
if (bucketsSeen.has('e2e') || bucketsSeen.has('visual')) {
  const recent = ghJson([
    'run',
    'list',
    '--workflow=ci.yml',
    '--status=failure',
    '--limit',
    '20',
    '--json',
    'databaseId,headBranch',
  ]);
  const others = recent.filter((r) => String(r.databaseId) !== String(runId));
  const { read, unreadable } = await readFailedSpecs([
    { databaseId: Number(runId), headBranch: run.headBranch },
    ...others,
  ]);
  const mine = read.find((r) => r.runId === Number(runId));
  thisRunRead = mine;
  console.log('## Failed tests, compared with other recent failed runs\n');
  if (!mine) {
    console.log(
      'Could not read this run’s logs, so there is no verdict. Open the job log.'
    );
  } else if (mine.specs.length === 0) {
    console.log(
      'No Playwright failure in the logs. The step died before or after the tests; open the job log.'
    );
  } else {
    const othersRead = read.length - 1;
    const mineKeys = new Set(mine.specs.map((s) => s.key));
    for (const g of groupRepeatFailures(read).filter((group) =>
      mineKeys.has(group.key)
    )) {
      const elsewhere = g.runIds.filter((id) => id !== Number(runId));
      console.log(`- \`${g.key}\``);
      if (elsewhere.length > 0) console.log(`  ${g.advice}`);
      else if (othersRead === 0)
        console.log(
          '  No other failed run could be read, so there is nothing to compare with.'
        );
      else
        console.log(
          '  Not seen in the other failed runs: suspect this change.'
        );
      if (elsewhere.length > 0)
        console.log(`  Also failed in: ${elsewhere.join(', ')}`);
    }
  }
  const missed = unreadable.filter((u) => u.runId !== Number(runId)).length;
  console.log(
    `\nCompared with ${read.length - (mine ? 1 : 0)} other failed run(s)${missed ? `; ${missed} more had unreadable logs` : ''}.\n`
  );
}

const thisRun = thisRunRead
  ? [thisRunRead]
  : (
      await readFailedSpecs([
        { databaseId: Number(runId), headBranch: run.headBranch },
      ])
    ).read;
console.log('## Why\n');
if (thisRun.length === 0) {
  console.log(
    'This run’s logs could not be read, so nothing is known about its cause.'
  );
} else {
  const { causes, unexplained } = explainRun(
    { databaseId: Number(runId), failures: thisRun[0].failures },
    loadKnownCauses()
  );
  for (const c of causes) {
    const then =
      c.kind === 'caught'
        ? 'Recorded as the branch’s own fault, which CI caught.'
        : 'Check it is the same cause. If that fix has landed, the failure came back.';
    console.log(
      `- Looks like ${CAUSES_DIR}/${c.id}.json: ${c.title}\n  ${then}`
    );
  }
  for (const f of unexplained)
    console.log(`- Nobody has explained this one: ${f.test}`);
  if (unexplained.length > 0)
    console.log(
      `  Find out why before fixing it: skill labs-ci-failure, \`npm run ci:causes -- --new ${runId}\`.`
    );
}
console.log(
  '\nProcess: docs/CI_FAILURE_LOOP.md. Known symptoms: docs/CI_RELIABILITY.md.'
);
