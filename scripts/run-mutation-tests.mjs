#!/usr/bin/env node
/**
 * Scoped mutation testing runner built on Stryker + Vitest.
 *
 * Usage:
 *   npm run test:mutate                                      # default pure-logic preset (rhythm + scoring + drive)
 *   npm run test:mutate -- --preset=rhythm                   # one named preset: rhythm | scoring | drive | all
 *   npm run test:mutate -- src/shared/rhythm/sectionRepeatSpan.ts
 *   npm run test:mutate -- src/foo/bar.ts --tests=src/foo/bar.test.ts
 *
 * Keeps runs fast (~20–45s) by pairing each source glob with its matching unit test files rather
 * than booting all 850 Vitest files. Writes HTML reports under `.cache/stryker-report/`.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const PRESETS = {
  rhythm: {
    mutate: ['src/shared/rhythm/sectionRepeatSpan.ts'],
    testFiles: ['src/shared/rhythm/sectionRepeatSpan.test.ts'],
  },
  scoring: {
    mutate: ['src/sight/scoring/perceptualScore.ts'],
    testFiles: ['src/sight/scoring/perceptualScore.test.ts'],
  },
  drive: {
    mutate: ['src/shared/drive/labsPortfolioConflictAnalysis.ts'],
    testFiles: ['src/shared/drive/labsPortfolioConflictAnalysis.test.ts'],
  },
};

function inferSiblingTest(sourceFile) {
  const candidates = [
    sourceFile.replace(/\.tsx?$/, '.test.ts'),
    sourceFile.replace(/\.tsx?$/, '.test.tsx'),
  ];
  return candidates.find((candidate) => candidate !== sourceFile && existsSync(candidate)) ?? null;
}

function parseArgs(argv) {
  let preset = null;
  const mutate = [];
  const testFiles = [];
  let extra = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') {
      extra = argv.slice(i + 1);
      break;
    }
    if (arg.startsWith('--preset=')) {
      preset = arg.slice('--preset='.length);
    } else if (arg === '--preset' && argv[i + 1]) {
      preset = argv[++i];
    } else if (arg.startsWith('--tests=')) {
      testFiles.push(...arg.slice('--tests='.length).split(',').filter(Boolean));
    } else if (arg === '--tests' && argv[i + 1]) {
      testFiles.push(...argv[++i].split(',').filter(Boolean));
    } else if (arg.startsWith('--mutate=')) {
      mutate.push(...arg.slice('--mutate='.length).split(',').filter(Boolean));
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        [
          'Usage: npm run test:mutate -- [--preset=rhythm|scoring|drive|all] [source-files...] [--tests=file1,file2]',
          '',
          `Presets: ${Object.keys(PRESETS).join(', ')}, all`,
        ].join('\n'),
      );
      process.exit(0);
    } else if (arg.startsWith('-')) {
      extra.push(arg);
    } else {
      mutate.push(arg);
    }
  }

  return { preset, mutate, testFiles, extra };
}

const { preset, mutate, testFiles, extra } = parseArgs(process.argv.slice(2));

let selectedMutate = [...mutate];
let selectedTests = [...testFiles];

if (preset && preset !== 'all') {
  const entry = PRESETS[preset];
  if (!entry) {
    console.error(`Unknown preset "${preset}". Choose one of: ${Object.keys(PRESETS).join(', ')}, all`);
    process.exit(1);
  }
  selectedMutate = [...entry.mutate, ...selectedMutate];
  selectedTests = [...entry.testFiles, ...selectedTests];
} else if (selectedMutate.length > 0 && selectedTests.length === 0) {
  for (const file of selectedMutate) {
    const inferred = inferSiblingTest(file);
    if (inferred) selectedTests.push(inferred);
  }
  if (selectedTests.length === 0) {
    console.error(
      `Could not infer sibling *.test.ts for: ${selectedMutate.join(', ')}. Pass --tests=<glob> so Stryker stays scoped.`,
    );
    process.exit(1);
  }
}

const strykerArgs = ['stryker', 'run', 'stryker.config.mjs'];
if (selectedMutate.length > 0) strykerArgs.push('--mutate', selectedMutate.join(','));
if (selectedTests.length > 0) strykerArgs.push('--testFiles', selectedTests.join(','));
strykerArgs.push(...extra);

const result = spawnSync('npx', strykerArgs, { stdio: 'inherit' });
process.exit(result.status ?? 1);
