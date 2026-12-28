#!/usr/bin/env node
/**
 * Run Vitest for apps touched in git diff vs merge base.
 * Usage: npm run test:changed-apps [-- base-ref]
 */
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { listRepoWideGuardTests } from './repoWideGuardTests.mjs';

function gitRef(base) {
  if (base) return base;
  try {
    execSync('git rev-parse --verify origin/main', { stdio: 'ignore' });
    return 'origin/main';
  } catch {
    return 'HEAD~1';
  }
}

function changedFiles(baseRef) {
  try {
    return execSync(`git diff --name-only ${baseRef}...HEAD`, {
      encoding: 'utf8',
    })
      .split('\n')
      .filter(Boolean);
  } catch {
    return execSync(`git diff --name-only ${baseRef} HEAD`, {
      encoding: 'utf8',
    })
      .split('\n')
      .filter(Boolean);
  }
}

const baseRef = gitRef(process.argv[2]);
const extraArgsIndex = process.argv.indexOf('--');
const vitestExtraArgs =
  extraArgsIndex >= 0 ? process.argv.slice(extraArgsIndex + 1).join(' ') : '';
const files = changedFiles(baseRef);

const docOnly = (f) =>
  f.endsWith('.md') ||
  /^(docs\/|\.cursor\/(rules|skills)\/|README\.md$|AGENTS\.md$|GEMINI\.md$|DEVELOPMENT\.md$|STYLE_GUIDE\.md$)/.test(
    f
  );
const e2eOnly = (f) => f.startsWith('e2e/') || f === 'playwright.config.ts';

if (files.length > 0 && files.every(docOnly)) {
  console.log('test:changed-apps: docs-only diff — skipping Vitest');
  process.exit(0);
}

if (files.length > 0 && files.every((f) => e2eOnly(f) || docOnly(f))) {
  console.log('test:changed-apps: e2e-only diff — skipping Vitest');
  process.exit(0);
}

// Worker tests live outside the root Vitest project (root: 'src'), so run their
// own suite + typecheck whenever the session BFF changes.
if (files.some((f) => f.startsWith('workers/labs-session-bff/'))) {
  console.log(
    'test:changed-apps: session BFF changed — worker vitest + typecheck'
  );
  if (!existsSync('workers/labs-session-bff/node_modules')) {
    execSync('npm ci --prefix workers/labs-session-bff --no-audit --no-fund', {
      stdio: 'inherit',
    });
  }
  execSync('npm run test:session-bff', { stdio: 'inherit' });
  execSync('npm run typecheck:session-bff', { stdio: 'inherit' });
}

// Same for the crash beacon, plus its end-to-end run under wrangler dev (about 15s): the Durable
// Object and the issue sync only meet there. Installs the worker's own deps on first use.
if (
  files.some(
    (f) =>
      f.startsWith('workers/labs-crash-beacon/') ||
      f === 'scripts/crashIssueSync.mjs' ||
      f === 'scripts/crashBeaconE2e.mjs'
  )
) {
  console.log(
    'test:changed-apps: crash beacon changed — worker vitest + typecheck + wrangler e2e'
  );
  if (!existsSync('workers/labs-crash-beacon/node_modules')) {
    execSync('npm ci --prefix workers/labs-crash-beacon --no-audit --no-fund', {
      stdio: 'inherit',
    });
  }
  execSync('npm run test:crash-beacon', { stdio: 'inherit' });
  execSync('npm run typecheck:crash-beacon', { stdio: 'inherit' });
  execSync('npm run test:crash-beacon:e2e', { stdio: 'inherit' });
}

const apps = new Set();
let shared = false;
let beatOnly = true;
for (const f of files) {
  if (f.startsWith('src/shared/')) shared = true;
  if (f.startsWith('e2e/')) continue;
  if (!f.startsWith('src/shared/beat/')) beatOnly = false;
  const m = f.match(/^src\/([^/]+)\//);
  if (m && m[1] !== 'shared') apps.add(m[1]);
}

if (beatOnly && files.length > 0) {
  console.log(
    'test:changed-apps: beat folder only — scoped beat tests (+ integration + benchmark)'
  );
  /*
   * `FAST_TESTS` is deliberately NOT set here.
   *
   * `vite.config.ts` computes `INCLUDE_BEAT_BENCHMARK = env === 'true' && FAST_TESTS !== 'true'`,
   * so setting FAST_TESTS suppressed the 30-case tempo benchmark in the one situation it exists
   * for: a diff confined to `src/shared/beat`. Combined with CI's full-mode run (which sets
   * INCLUDE_BEAT_BENCHMARK but not RUN_INTEGRATION_TESTS), the benchmark and the short-clip
   * integration tests could never execute in the same invocation — so no single run ever
   * exercised the whole tempo surface.
   *
   * The run is already scoped to one folder, so the extra ~95s only lands on beat changes.
   */
  execSync('npx vitest run src/shared/beat', {
    stdio: 'inherit',
    env: {
      ...process.env,
      RUN_INTEGRATION_TESTS: 'true',
      INCLUDE_BEAT_BENCHMARK: 'true',
    },
  });
  process.exit(0);
}

if (shared || apps.size === 0 || apps.size > 3) {
  console.log('test:changed-apps: running test:fast (shared or broad diff)');
  const extra = vitestExtraArgs ? ` -- ${vitestExtraArgs}` : '';
  execSync(`npm run test:fast:once${extra}`, {
    stdio: 'inherit',
  });
  process.exit(0);
}

// Shared tests that read app code off disk govern every app, so a per-app scoped run would skip
// them on exactly the PR that breaks them. The set is derived, not listed — see repoWideGuardTests.mjs.
const repoWideGuards = listRepoWideGuardTests();
console.log(
  `test:changed-apps: ${repoWideGuards.length} repo-wide guard tests`
);
execSync(
  `npx vitest run ${repoWideGuards.join(' ')} --passWithNoTests ${vitestExtraArgs}`.trim(),
  {
    stdio: 'inherit',
  }
);

for (const app of apps) {
  console.log(`test:changed-apps: vitest src/${app}`);
  // --passWithNoTests: non-app src dirs (e.g. src/types) have no Vitest files.
  execSync(
    `npx vitest run "src/${app}" --passWithNoTests ${vitestExtraArgs}`.trim(),
    {
      stdio: 'inherit',
    }
  );
}

console.log('test:changed-apps: ok');
