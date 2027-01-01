#!/usr/bin/env node
/**
 * Which browser tests a CI run needs. A pull request is scoped by its diff (`classifyCiE2eScope` in
 * `scripts/lib/changedFiles.mjs`). A merge_group tests the combined merge-queue tree in full unless
 * every changed file is non-browser (docs/tests/rules). A push to main is never scoped: it runs
 * nothing when earlier runs tested this exact code in full (ciTestedTree.mjs), else everything,
 * since main may hold two merges nobody tested together.
 *
 * Usage:
 *   node scripts/ciE2eScope.mjs --event pull_request --base-ref origin/main
 *   node scripts/ciE2eScope.mjs --event merge_group --base-ref <base_sha>
 *   node scripts/ciE2eScope.mjs --event push [--tested true|false]
 *
 * Appends `mode=skip|scoped|full` to $GITHUB_OUTPUT.
 * Unit tests: src/shared/ciCost.test.ts.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { classifyCiE2eScope } from './lib/changedFiles.mjs';

export function resolveCiE2eScope({ event, tested = false, changedFiles = [] }) {
  if (event === 'merge_group') {
    const classified = classifyCiE2eScope(changedFiles);
    return classified.mode === 'skip'
      ? classified
      : { mode: 'full', reason: 'Merge group — running full e2e on the combined tree' };
  }
  if (event !== 'pull_request') {
    return tested
      ? { mode: 'skip', reason: 'Push to main — exact tree already tested in full' }
      : { mode: 'full', reason: 'Not a pull request — running full e2e' };
  }
  return classifyCiE2eScope(changedFiles);
}

function parseArgs(argv) {
  let event = process.env.GITHUB_EVENT_NAME || '';
  let baseRef = '';
  let tested = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--event' && argv[i + 1] !== undefined) event = argv[++i];
    else if (arg === '--base-ref' && argv[i + 1] !== undefined) baseRef = argv[++i];
    else if (arg === '--tested' && argv[i + 1] !== undefined) tested = argv[++i] === 'true';
  }
  return { event, baseRef, tested };
}

function diffFiles(baseRef) {
  if (!baseRef) return [];
  try {
    return execFileSync('git', ['diff', '--no-renames', '--name-only', baseRef, 'HEAD'], { encoding: 'utf8' })
      .split('\n')
      .filter(Boolean);
  } catch {
    return [];
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { event, baseRef, tested } = parseArgs(process.argv.slice(2));
  const { mode, reason } = resolveCiE2eScope({ event, tested, changedFiles: diffFiles(baseRef) });
  console.log(`${reason} (mode=${mode})`);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `mode=${mode}\n`);
  }
}
