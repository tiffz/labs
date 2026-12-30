#!/usr/bin/env node
/**
 * Single e2e scope classifier for both `ci.yml` and `e2e-prod-build.yml`.
 *
 * Replaces duplicated inline bash grep blocks in the two workflows with one tested function
 * (`classifyCiE2eScope` in `scripts/lib/changedFiles.mjs`).
 *
 * Usage:
 *   node scripts/ciE2eScope.mjs --event pull_request --base-ref origin/main
 *   node scripts/ciE2eScope.mjs --event push --base-ref <before-sha> [--tested true|false] [--push-full]
 *
 * Appends `mode=skip|scoped|full` and `run=true|false` to $GITHUB_OUTPUT.
 * Unit tests: src/shared/ciCost.test.ts.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { classifyCiE2eScope } from './lib/changedFiles.mjs';

export function resolveCiE2eScope({ event, tested = false, pushFull = false, changedFiles = [] }) {
  if (event !== 'pull_request') {
    if (tested) {
      return { mode: 'skip', run: false, reason: 'Push to main — exact tree already passed on a PR' };
    }
    if (pushFull) {
      return { mode: 'full', run: true, reason: 'Push to main — running full e2e' };
    }
  }
  const { mode, reason } = classifyCiE2eScope(changedFiles);
  return { mode, run: mode !== 'skip', reason };
}

function parseArgs(argv) {
  let event = process.env.GITHUB_EVENT_NAME || '';
  let baseRef = '';
  let tested = false;
  let pushFull = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--event' && argv[i + 1] !== undefined) event = argv[++i];
    else if (arg === '--base-ref' && argv[i + 1] !== undefined) baseRef = argv[++i];
    else if (arg === '--tested' && argv[i + 1] !== undefined) tested = argv[++i] === 'true';
    else if (arg === '--push-full') pushFull = true;
  }
  return { event, baseRef, tested, pushFull };
}

function diffFiles(baseRef) {
  if (!baseRef) return [];
  try {
    return execFileSync('git', ['diff', '--name-only', baseRef, 'HEAD'], { encoding: 'utf8' })
      .split('\n')
      .filter(Boolean);
  } catch {
    return [];
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { event, baseRef, tested, pushFull } = parseArgs(process.argv.slice(2));
  const changedFiles = event !== 'pull_request' && (tested || pushFull) ? [] : diffFiles(baseRef);
  const { mode, run, reason } = resolveCiE2eScope({ event, tested, pushFull, changedFiles });
  console.log(`${reason} (mode=${mode}, run=${run})`);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `mode=${mode}\nrun=${run}\n`);
  }
}
