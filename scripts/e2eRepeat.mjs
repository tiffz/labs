/**
 * Which browser tests a PR must pass several times in a row, and how many times.
 *
 * Why: a new Stanza timing test passed all 3 CI runs on its own PR, merged, then failed 9 of the next
 * 21 and blocked other PRs. A test that fails that often passes ten runs in a row less than 1% of the
 * time, so repeating a new or changed spec catches it on the PR that adds it.
 *
 * Repeats miss a race that is lost one time in fifty. On 2026-12-26 five passes of every spec, 1,860
 * runs, found one failure; one pass with the test lagging behind the page (e2e/helpers/lateTest.ts)
 * found seven, and CI's slower machine an eighth, all real. So each spec also runs once late.
 *
 * The runner is run-repeat-e2e.mjs; ciE2eLegs.mjs decides whether CI starts the leg at all. Guard:
 * src/shared/e2eRepeat.test.ts.
 */
import { execFileSync } from 'node:child_process';

export const REPEATS = 10;
/** Below this a repeat says little: a test that fails 1 run in 4 passes twice more often than not. */
export const MIN_REPEATS = 3;
/** About 7 minutes at CI's 2.9 s a run, inside the smoke legs it runs beside. Covers every spec file today. */
export const MAX_TEST_RUNS = 150;

/**
 * How far a late run lags. Longer than the moments the recorded races missed (a request sent on the
 * click, a 75 ms clip), and short enough that a passing test takes seconds longer, not minutes.
 */
export const LATE_MS = 1000;

/** Specs in the Playwright `e2e` project (its `testMatch`). A screenshot either matches or not, so visual specs stay out. */
export function repeatableSpecs(files) {
  return files.filter((f) => /^(e2e|src\/(.+\/)?e2e)\/.*\.spec\.ts$/.test(f) && !f.endsWith('.visual.spec.ts'));
}

/** Repeatable specs added or changed since `baseRef`. Throws when git cannot tell, which is not "none". */
export function changedSpecs(baseRef) {
  const diff = execFileSync('git', ['diff', '--name-only', '--diff-filter=d', `${baseRef}...HEAD`], { encoding: 'utf8' });
  return repeatableSpecs(diff.split('\n').filter(Boolean));
}

/** Playwright reads a file argument as a regular expression, so `a[b].spec.ts` would match nothing and pass. */
export const fileFilter = (file) => file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The e2e legs CI starts. Idle legs still boot a runner and install Playwright, so skip mode keeps
 * one no-op leg (for the non-empty matrix), scoped mode drops `smoke-2`, and `repeat` starts only
 * when there is a changed spec to repeat.
 */
export function e2eLegs(specsToRepeat, mode = 'full') {
  if (mode === 'skip') return ['smoke-1'];
  const base = mode === 'scoped' ? ['smoke-1', 'visual'] : ['smoke-1', 'smoke-2', 'visual'];
  return [...base, ...(specsToRepeat.length > 0 ? ['repeat'] : [])];
}

/** How often to run each of `testCount` tests, or 0 when there are too many to repeat usefully. */
export function repeatsFor(testCount) {
  if (testCount === 0) return 0;
  const repeats = Math.min(REPEATS, Math.floor(MAX_TEST_RUNS / testCount));
  return repeats >= MIN_REPEATS ? repeats : 0;
}

/** Whether to run `testCount` tests once late. One run each, so it covers PRs too big to repeat. */
export const runsLate = (testCount) => testCount > 0 && testCount <= MAX_TEST_RUNS;
