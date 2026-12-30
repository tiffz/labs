#!/usr/bin/env node
/**
 * Parallel presubmit — same gate as scripts/presubmit.sh ran sequentially,
 * restructured into dependency stages so independent checks share the wall
 * clock. How long it takes: docs/CI_PATH_SCOPING.md § Time budgets.
 *
 * Stages:
 *   1. Diff classification, and is Playwright's browser here (scripts/require-browser.mjs).
 *   2. Static checks (scripts + lint + typecheck + knip) — all parallel. Docs-only diffs stop here.
 *   3. Build ∥ scoped Vitest (independent of each other).
 *   4. Scoped e2e smoke — alone, so interaction-latency budgets aren't
 *      skewed by concurrent CPU load.
 *
 * Output per task is buffered and printed on completion, so logs stay
 * readable despite concurrency.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const startedAt = Date.now();

function runTask(name, command, args) {
  return new Promise((resolve) => {
    const taskStart = Date.now();
    const child = spawn(command, args, { env: process.env });
    let output = '';
    child.stdout.on('data', (d) => (output += d));
    child.stderr.on('data', (d) => (output += d));
    child.on('close', (code) => {
      const secs = ((Date.now() - taskStart) / 1000).toFixed(1);
      const status = code === 0 ? 'ok' : `FAILED (exit ${code})`;
      console.log(`\n== presubmit: ${name} — ${status} in ${secs}s ==`);
      if (code !== 0) {
        console.log(output.trimEnd());
      }
      resolve({ name, code, output });
    });
  });
}

const npmRun = (name, script) => () => runTask(name, 'npm', ['run', '--silent', script]);

const sequential = process.env.LABS_PRESUBMIT_SEQUENTIAL === '1';

async function runStage(label, taskFactories) {
  console.log(`\n=== presubmit stage: ${label}${sequential ? ' [sequential]' : ''} ===`);
  let results;
  if (sequential) {
    results = [];
    for (const factory of taskFactories) {
      const result = await factory();
      results.push(result);
      if (result.code !== 0) break;
    }
  } else {
    results = await Promise.all(taskFactories.map((f) => f()));
  }
  const failed = results.filter((r) => r.code !== 0);
  if (failed.length > 0) {
    console.error(`\npresubmit: stage "${label}" failed: ${failed.map((f) => f.name).join(', ')}`);
    process.exit(1);
  }
}

// Before anything else: every gate below runs what is installed, and a checkout that missed an
// `npm ci` after a pull tests a different toolchain than CI does. Resyncs in ~15s when drifted.
if (spawnSync('npm', ['run', '--silent', 'check:node-modules-sync'], { stdio: 'inherit' }).status !== 0) {
  process.exit(1);
}

const classResult = spawnSync('node', ['scripts/diff-change-class.mjs', '--json'], {
  encoding: 'utf8',
});
// An answer it cannot read means the full gate.
const changeClass = /"classification": "([\w-]+)"/.exec(classResult.stdout)?.[1] ?? 'default';
console.log(`\n== presubmit: diff class = ${changeClass} ==`);

// The page load gate and the browser tests come last, so a missing browser would show after every slow step.
if (changeClass !== 'docs-only' && spawnSync('node', [`${import.meta.dirname}/require-browser.mjs`], { stdio: 'inherit' }).status !== 0) {
  process.exit(1);
}

const staticChecks = [
  npmRun('import boundaries', 'check:import-boundaries'),
  npmRun('ui copy', 'check:ui-copy'),
  npmRun('doc links', 'check:doc-links'),
  npmRun('agent docs', 'check:agent-docs'),
  // Also a required CI job that presubmit was missing: fails when `.claude/` drifts
  // from `.agents/`, which happens any time a rule is edited without regenerating.
  npmRun('agent guidance current', 'check:agent-guidance'),
  npmRun('shared theme contract', 'check:shared-theme-contract'),
  npmRun('chrome UI contract', 'check:chrome-ui'),
  npmRun('menu a11y contract', 'check:menu-a11y'),
  npmRun('volume slider contract', 'check:volume-slider'),
  npmRun('app quality contract', 'check:app-quality'),
  npmRun('css important baseline', 'check:css-important'),
  npmRun('css import order', 'check:css-import-order'),
  npmRun('icon font', 'check:icon-font'),
  npmRun('workflow guardrails', 'check:workflows'),
  npmRun('opsec guard', 'check:opsec'),
  npmRun('nightly agent limits', 'check:nightly-limits'),
  npmRun('shared catalog current', 'check:shared-catalog'),
  npmRun('labs catalog current', 'check:labs-catalog'),
  npmRun('knip config comments', 'check:knip-config'),
  npmRun('registry drift', 'check:registry-drift'),
  npmRun('e2e reach', 'check:e2e-reach'),
  npmRun('lint', 'lint'),
  npmRun('knip', 'knip'),
  // One compile, not two. `typecheck` (tsconfig.app.json) is a strict subset of `typecheck:full`
  // (tsconfig.json): every override in the app config — noUnusedLocals/Parameters false, wider
  // lib, extra types — relaxes it. Running both cost a second full tsc pass and caught nothing
  // the first did not. The former `check:tsc-ratchet` wrapper reached its baseline of 0, which was
  // the plan for it; a ratchet at zero is a plain
  // gate, so it is now one. CI runs this same script.
  npmRun('typecheck (full: src + tests + e2e)', 'typecheck:full'),
  // CI runs this as a required job. It was NOT in presubmit, so a local run could be fully green
  // while the push failed minutes later on a gate the developer never saw — the single biggest
  // source of wasted push cycles in this repo. Every blocking CI job belongs here.
  npmRun('react-hooks ratchet', 'check:react-hooks-ratchet'),
];
if (existsSync('src/muscle/main.tsx')) {
  staticChecks.push(npmRun('muscle public assets', 'muscle:validate-assets'));
}

await runStage('static checks (parallel)', staticChecks);

if (changeClass === 'docs-only') {
  console.log('presubmit: docs-only diff — skipping build, Vitest, and e2e (see docs/CI_PATH_SCOPING.md)');
  finish(0);
}

const buildAndTests = [npmRun('production build', 'build')];
if (changeClass !== 'e2e-only') {
  buildAndTests.push(npmRun('test:changed-apps (scoped Vitest vs main)', 'test:changed-apps'));
} else {
  console.log('presubmit: skipping test:changed-apps (e2e-only diff)');
}
await runStage('build + scoped Vitest (parallel)', buildAndTests);

await runStage('built-artifact gates', [
  () => runTask('bundle size gate', 'node', ['scripts/bundle-size-report.mjs', '--skip-build', '--check']),
  // Catches a production build that embedded React's development bundle (see #211).
  () => runTask('production build mode', 'node', ['scripts/check-prod-build-mode.mjs']),
  npmRun('page load gate', 'check:page-load'),
]);

await runStage('scoped e2e smoke', [npmRun('scoped e2e smoke', 'test:e2e:scoped')]);

finish(0);

function finish(code) {
  const totalSec = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(`\npresubmit: all checks passed (${totalSec}s)`);
  process.exit(code);
}
