#!/usr/bin/env node
/**
 * Run new and changed browser specs several times in a row (e2eRepeat.mjs says why and how often).
 *
 *   node scripts/run-repeat-e2e.mjs origin/main           specs this branch changed (CI, on PRs)
 *   npm run test:e2e:repeat -- e2e/smoke/x.spec.ts        these specs, to prove a flake is fixed
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { MAX_TEST_RUNS, MIN_REPEATS, REPEATS, repeatableSpecs, repeatsFor } from './e2eRepeat.mjs';
import { listedTests } from './e2eReach.mjs';

/** Quarantined tests are known to fail; soaks take minutes each and run nightly. */
const SELECT = ['playwright', 'test', '--project=e2e', '--grep-invert', '@soak|@flaky', '--pass-with-no-tests'];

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
// A failed diff must stop the run: "no changed specs" and "could not tell" would look the same.
const files = named
  ? args
  : execFileSync('git', ['diff', '--name-only', '--diff-filter=d', `${args[0]}...HEAD`], { encoding: 'utf8' }).split('\n');
const specs = repeatableSpecs(files.filter(Boolean).map((f) => path.relative('.', f)));
/** Someone who names a spec wants proof, so running nothing is a failure. On a PR it is normal. */
function nothingToRun(why) {
  console.log(`run-repeat-e2e: ${why}`);
  process.exit(named ? 2 : 0);
}
if (specs.length === 0) nothingToRun(named ? 'visual specs are not repeated.' : 'no new or changed browser specs.');

const listing = execFileSync('npx', [...SELECT, '--list', '--reporter=json', ...specs], {
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
  stdio: ['ignore', 'pipe', 'inherit'],
});
const count = listedTests(JSON.parse(listing), process.cwd()).length;
console.log(`run-repeat-e2e: ${count} test(s) in ${specs.join(', ')}`);
if (count === 0) nothingToRun('every test there is tagged @flaky or @soak. Remove the tag to prove a fix.');
const repeats = named ? REPEATS : repeatsFor(count);
if (repeats === 0) {
  console.log(
    `::warning title=Changed browser tests were not repeated::${count} tests is too many to run ${MIN_REPEATS} times each ` +
      `inside ${MAX_TEST_RUNS} runs. Split the PR, or run npm run test:e2e:repeat on the specs whose behaviour changed.`,
  );
  process.exit(0);
}

console.log(`run-repeat-e2e: each must pass ${repeats} times in a row.`);
const run = spawnSync('npx', [...SELECT, `--repeat-each=${repeats}`, ...specs], { stdio: 'inherit' });
if (run.status !== 0) {
  console.error(
    `\nrun-repeat-e2e: a test that passes only sometimes fails here before it can fail for everyone else.` +
      ` Find what varies between runs (docs/FLAKY_TESTS.md). Do not rerun until it is green.`,
  );
}
process.exit(run.status ?? 1);
