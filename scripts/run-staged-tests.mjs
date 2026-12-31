#!/usr/bin/env node
/**
 * Run Vitest scoped to git **staged** files (Husky pre-commit).
 * Mirrors CI path scoping — narrow app edits run one app; shared/tooling runs test:fast.
 *
 * Usage: npm run test:staged
 */
import { execSync } from 'node:child_process';
import { listRepoWideGuardTests } from './repoWideGuardTests.mjs';

function run(cmd, env = {}) {
  execSync(cmd, {
    stdio: 'inherit',
    env: { ...process.env, FAST_TESTS: 'true', ...env },
  });
}

const files = execSync('git diff --no-renames --cached --name-only', { encoding: 'utf8' }).split('\n').filter(Boolean);
if (files.length === 0) {
  console.log('test:staged: no staged files');
  process.exit(0);
}

const BPM_BENCHMARK =
  /^src\/shared\/beat\/(bpmDetectionBenchmark\.test|regression\/(tempoDetectorInterface|tempoDetectors|tempoDetectorCore|syntheticAudioGenerator)|tempoEnsemble)\.ts$/;
const CROSS_CUTTING =
  /^(src\/shared\/|vite\.config|vitest\.config|package\.json|package-lock\.json|scripts\/|\.github\/workflows\/|eslint\.config|tsconfig)/;

if (files.some((f) => BPM_BENCHMARK.test(f))) {
  console.log('test:staged: BPM benchmark files — full beat suite');
  run('npm test', { INCLUDE_BEAT_BENCHMARK: 'true', FAST_TESTS: '' });
  process.exit(0);
}

if (files.some((f) => /\.regression\.test\.tsx?$/.test(f))) {
  console.log('test:staged: regression tests — full Vitest');
  run('npm test', { FAST_TESTS: '' });
  process.exit(0);
}

const apps = new Set(files.map((f) => f.match(/^src\/([^/]+)\//)?.[1]).filter(Boolean));
if (files.some((f) => CROSS_CUTTING.test(f)) || apps.size === 0 || apps.size > 3) {
  console.log('test:staged: shared or broad diff — test:fast');
  // The push that follows runs the same suite on the same code, and finds this pass.
  run('npm run test:fast:once');
  // The fast suite leaves out slow-named files, and 12 of them are the Cats regression tests.
  if (apps.has('cats')) run('npx vitest run --passWithNoTests src/cats', { FAST_TESTS: '' });
  process.exit(0);
}

// Every test of each app, slow-named ones too, and the shared tests that read app code off disk (about
// 15 s): the same set presubmit runs. --passWithNoTests: some app dirs hold only data (labsHome).
const folders = [...apps].map((app) => `src/${app}/`);
console.log(`test:staged: ${folders.join(' ')} and the repo-wide guards`);
run(`npx vitest run --passWithNoTests ${[...folders, ...listRepoWideGuardTests()].join(' ')}`, { FAST_TESTS: '' });

console.log('test:staged: ok');
