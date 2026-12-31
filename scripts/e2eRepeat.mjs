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
 * The runner is run-repeat-e2e.mjs; ciE2eLegs.mjs decides whether CI starts the leg at all. On your
 * machine, run-scoped-e2e.mjs runs the changed specs late too, before the push. Guard:
 * src/shared/e2eRepeat.test.ts.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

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
  const diff = execFileSync('git', ['diff', '--no-renames', '--name-only', '--diff-filter=d', `${baseRef}...HEAD`], { encoding: 'utf8' });
  return repeatableSpecs(diff.split('\n').filter(Boolean));
}

/** Playwright reads a file argument as a regular expression, so `a[b].spec.ts` would match nothing and pass. */
export const fileFilter = (file) => file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The e2e legs CI starts. An idle leg still boots a runner and installs Playwright, so scoped mode
 * drops `smoke-2`, and `repeat` starts only when there is a changed spec to repeat. In skip mode
 * ci.yml skips the whole job.
 */
export function e2eLegs(specsToRepeat, mode = 'full') {
  if (mode === 'skip') return [];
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

/** Quarantined tests are known to fail; soaks take minutes each and run nightly. */
export const SET_ASIDE = '@soak|@flaky';
export const runnable = (test) => !new RegExp(SET_ASIDE, 'i').test(test.grepTitle);

/** Run `specs` once with the test behind the page. Returns the exit code, and explains a failure. */
export function runLate(specs) {
  console.log(`e2e late run: ${specs.join(', ')}, once with the test ${LATE_MS} ms behind the page.`);
  const { status } = spawnSync(
    'npx',
    ['playwright', 'test', '--project=e2e', '--grep-invert', SET_ASIDE, ...specs.map(fileFilter)],
    { stdio: 'inherit', env: { ...process.env, LABS_E2E_LATE_MS: String(LATE_MS) } },
  );
  if (status !== 0) {
    console.error(
      `\ne2e late run: failed with the test ${LATE_MS} ms behind the page. If it passes at normal speed,` +
        ` it races the app: it starts listening after the act, looks for something that has already ended,` +
        ` or uses a lookup that stops being unique (docs/FLAKY_TESTS.md § Tests that race the app). To see it` +
        ` again: LABS_E2E_LATE_MS=${LATE_MS} npx playwright test --project=e2e ${specs.join(' ')}`,
    );
  }
  return status ?? 1;
}

/** Whether a spec, or a helper it imports from e2e/helpers at any depth, reads LATE_MS. */
function readsLateMs(file, read, seen = new Set()) {
  if (seen.has(file)) return false;
  seen.add(file);
  const source = read(file);
  if (/\bLATE_MS\b/.test(source)) return true;
  return [...source.matchAll(/\bfrom\s+['"](\.[^'"]+)['"]/g)]
    .map(([, target]) => path.posix.join(path.posix.dirname(file), target))
    .filter((target) => target.startsWith('e2e/helpers/'))
    .some((target) => readsLateMs(target.endsWith('.ts') ? target : `${target}.ts`, read, seen));
}

/**
 * How a local scoped run treats the browser specs the branch changed: `late` run late, and `replaced`
 * are the ones of those that then need no normal run. A spec keeps its normal run when a late run
 * leaves some of it out: a `@soak` test, or a check that reads LATE_MS to skip itself, in the spec or
 * in a helper it imports (interactionLatency.ts drops its budgets).
 */
export function lateSpecs(changedFiles, tests, readSpec = (file) => readFileSync(file, 'utf8')) {
  const changed = tests.filter((t) => t.project === 'e2e' && changedFiles.includes(t.file));
  const runs = changed.filter(runnable);
  if (!runsLate(runs.length)) return { late: [], replaced: [], tooMany: runs.length > 0 };
  const late = [...new Set(runs.map((t) => t.file))];
  const partial = (file) =>
    changed.some((t) => t.file === file && t.tags.includes('@soak')) || readsLateMs(file, readSpec);
  return { late, replaced: late.filter((file) => !partial(file)), tooMany: false };
}
