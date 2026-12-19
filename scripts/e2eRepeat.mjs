/**
 * Which browser tests a PR must pass several times in a row, and how many times.
 *
 * Why: a new Stanza timing test passed all 3 CI runs on its own PR, merged, then failed 9 of the next
 * 21 and blocked other PRs. A test that fails that often passes ten runs in a row less than 1% of the
 * time, so repeating a new or changed spec catches it on the PR that adds it.
 *
 * Pure part; the runner is run-repeat-e2e.mjs. Guard: src/shared/e2eRepeat.test.ts.
 */

export const REPEATS = 10;
/** Below this a repeat says little: a test that fails 1 run in 4 passes twice more often than not. */
export const MIN_REPEATS = 3;
/** About 6 minutes at CI's 2.3 s a test, inside the smoke legs it runs beside. Covers every spec file today. */
export const MAX_TEST_RUNS = 150;

/** Specs in the Playwright `e2e` project. A screenshot either matches or not, so visual specs stay out. */
export function repeatableSpecs(files) {
  return files.filter((f) => /^(e2e|src\/[^/]+\/e2e)\/.*\.spec\.ts$/.test(f) && !f.endsWith('.visual.spec.ts'));
}

/** How often to run each of `testCount` tests, or 0 when there are too many to repeat usefully. */
export function repeatsFor(testCount) {
  if (testCount === 0) return 0;
  const repeats = Math.min(REPEATS, Math.floor(MAX_TEST_RUNS / testCount));
  return repeats >= MIN_REPEATS ? repeats : 0;
}
