#!/usr/bin/env node
/**
 * Run new and changed browser specs once late, then several times in a row (e2eRepeat.mjs says why
 * and how often).
 *
 *   node scripts/run-repeat-e2e.mjs origin/main           specs this branch changed (CI, on PRs)
 *   npm run test:e2e:repeat -- e2e/smoke/x.spec.ts        these specs, to prove a flake is fixed
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { newQuarantines } from './e2eQuarantine.mjs';
import {
  LATE_MS,
  MAX_TEST_RUNS,
  MIN_REPEATS,
  REPEATS,
  changedSpecs,
  fileFilter,
  repeatableSpecs,
  repeatsFor,
  runsLate,
} from './e2eRepeat.mjs';
import { listedTests } from './e2eReach.mjs';

/** Quarantined tests are known to fail; soaks take minutes each and run nightly. */
const SET_ASIDE = '@soak|@flaky';
const PLAYWRIGHT = ['playwright', 'test', '--project=e2e'];

const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

const args = process.argv.slice(2);
if (args.length === 0) {
  console.error('Usage: node scripts/run-repeat-e2e.mjs <base-ref | spec files...>');
  process.exit(2);
}
const named = args.every((a) => a.endsWith('.spec.ts'));
const missing = named ? args.filter((a) => !existsSync(a)) : [];
if (missing.length > 0) {
  console.error(`run-repeat-e2e: no such spec: ${missing.join(', ')}`);
  process.exit(2);
}
const specs = named ? repeatableSpecs(args.map((f) => path.relative('.', f))) : changedSpecs(args[0]);
/** Someone who names a spec wants proof, so running nothing is a failure. On a PR it is normal. */
function nothingToRun(why) {
  console.log(`run-repeat-e2e: ${why}`);
  process.exit(named ? 2 : 0);
}
if (specs.length === 0) nothingToRun(named ? 'visual specs are not repeated.' : 'no new or changed browser specs.');

const files = specs.map(fileFilter);
const listing = execFileSync('npx', [...PLAYWRIGHT, '--list', '--reporter=json', ...files], {
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
  stdio: ['ignore', 'pipe', 'inherit'],
});
const tests = listedTests(JSON.parse(listing), process.cwd());

if (!named) {
  const base = git('merge-base', args[0], 'HEAD').trim();
  const { added, unknown } = newQuarantines(
    tests,
    (file) => (git('ls-tree', '--name-only', base, '--', file) === '' ? null : git('show', `${base}:${file}`)),
    (file) => readFileSync(file, 'utf8'),
  );
  if (unknown.length > 0) {
    console.log(`::warning title=Is this quarantined test new?::Its title is built at run time, so CI cannot tell: ${unknown.join(', ')}`);
  }
  if (added.length > 0) {
    console.error(
      `run-repeat-e2e: a new test cannot start in quarantine: ${added.join(', ')}.` +
        ' Fix it or leave it out. To quarantine a test already on main, keep its title and file name (docs/FLAKY_TESTS.md).',
    );
    process.exit(1);
  }
}

const count = tests.filter((t) => !new RegExp(SET_ASIDE, 'i').test(t.grepTitle)).length;
console.log(`run-repeat-e2e: ${count} test(s) in ${specs.join(', ')}`);
if (count === 0) nothingToRun('every test there is tagged @flaky or @soak. Remove the tag to prove a fix.');

const runTests = (extraArgs, env = {}) =>
  spawnSync('npx', [...PLAYWRIGHT, '--grep-invert', SET_ASIDE, ...extraArgs, ...files], {
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });

// Late first: it is one run, and a race it finds would only waste the repeats.
if (named || runsLate(count)) {
  console.log(`run-repeat-e2e: once with the test ${LATE_MS} ms behind the page.`);
  const late = runTests([], { LABS_E2E_LATE_MS: String(LATE_MS) });
  if (late.status !== 0) {
    console.error(
      `\nrun-repeat-e2e: failed with the test ${LATE_MS} ms behind the page. If it passes at normal speed,` +
        ` it races the app: it starts listening after the act, looks for something that has already ended,` +
        ` or uses a lookup that stops being unique (docs/FLAKY_TESTS.md § Tests that race the app). To see it` +
        ` again: LABS_E2E_LATE_MS=${LATE_MS} npx playwright test --project=e2e ${specs.join(' ')}`,
    );
    process.exit(late.status ?? 1);
  }
}

const repeats = named ? REPEATS : repeatsFor(count);
if (repeats === 0) {
  console.log(
    `::warning title=Changed browser tests were not repeated::${count} tests is too many to run ${MIN_REPEATS} times each ` +
      `inside ${MAX_TEST_RUNS} runs${runsLate(count) ? '' : ', or once late'}. Split the PR, or run npm run test:e2e:repeat on the specs whose behaviour changed.`,
  );
  process.exit(0);
}

console.log(`run-repeat-e2e: each must pass ${repeats} times in a row.`);
const run = runTests([`--repeat-each=${repeats}`]);
if (run.status !== 0) {
  console.error(
    `\nrun-repeat-e2e: a test that passes only sometimes fails here before it can fail for everyone else.` +
      ` Find what varies between runs (docs/FLAKY_TESTS.md). Do not rerun until it is green.`,
  );
}
process.exit(run.status ?? 1);
