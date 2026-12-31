#!/usr/bin/env node
/**
 * Run Playwright smokes scoped to apps changed vs merge base.
 * Usage: node scripts/run-scoped-e2e.mjs [base-ref]
 * Default base: origin/main or HEAD~1
 *
 * On your machine, the specs the branch changed first run late (e2eRepeat.mjs), in place of their
 * normal run, so a test that races the app fails before the push. CI's `repeat` leg does that there,
 * so in CI this script only runs them as normal. Guards: src/shared/ciScopeGuardrails.test.ts,
 * src/shared/e2eRepeat.test.ts.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { QUARANTINE_TAG } from './e2eQuarantine.mjs';
import { playwrightTests } from './e2eReach.mjs';
import { MAX_TEST_RUNS, lateSpecs, repeatableSpecs, runLate } from './e2eRepeat.mjs';
import { listApps } from './lib/appPages.mjs';
import { listChangedFiles, needsFullE2eSmoke, resolveBaseRef } from './lib/changedFiles.mjs';
import { scopedSpecsForApp, scopedTestList } from './scopedE2eSpecs.mjs';

/**
 * Extra specs per app; an app without any needs no row. Every app gets its own specs, by name or
 * folder (scopedE2eSpecs.mjs), its boot test and its phone check. List only cross-app specs here.
 */
const APP_SMOKE_SPECS = {
  encore: [
    'e2e/smoke/drive-sync-merge-guards.spec.ts',
    'e2e/smoke/layout-heuristics-encore.spec.ts',
    'e2e/smoke/scroll-sanity-encore.spec.ts',
  ],
  gesture: [
    'e2e/smoke/drive-sync-merge-guards.spec.ts',
    'e2e/smoke/layout-heuristics-gesture.spec.ts',
    'e2e/smoke/scroll-sanity-gesture.spec.ts',
  ],
  sight: ['e2e/smoke/layout-heuristics-sight.spec.ts'],
  drums: [
    'e2e/smoke/metronome-advanced-settings.spec.ts',
    'e2e/smoke/layout-heuristics-drums.spec.ts',
  ],
  stanza: [
    'e2e/smoke/drive-sync-merge-guards.spec.ts',
    'e2e/smoke/layout-heuristics-stanza.spec.ts',
    'e2e/smoke/scroll-sanity-stanza.spec.ts',
  ],
  words: ['e2e/smoke/layout-heuristics-words.spec.ts'],
  chords: ['e2e/smoke/layout-heuristics-chords.spec.ts'],
  zinebox: [
    'e2e/smoke/drive-sync-merge-guards.spec.ts',
    'e2e/smoke/layout-heuristics-zinebox.spec.ts',
  ],
  lyrefly: ['e2e/smoke/drive-sync-merge-guards.spec.ts'],
  palette: ['e2e/smoke/palettegen.spec.ts'],
  scrapboard: ['e2e/smoke/scrapboard.spec.ts'],
  muscle: ['e2e/smoke/layout-heuristics-muscle.spec.ts'],
  melodia: ['e2e/smoke/layout-heuristics-melodia.spec.ts'],
  labsHome: [
    'e2e/home-init.spec.ts',
    { file: 'e2e/smoke/app-shells.spec.ts', grep: 'boots /$' },
    { file: 'e2e/smoke/responsive-all-apps.spec.ts', grep: 'floor /$' },
  ],
};

/** The boot test and the phone check of one app. Muscle boots in its own spec (`ownBootSpec`). */
const shellSpecs = (app) =>
  [...(app === 'muscle' ? [] : ['app-shells']), 'responsive-all-apps'].map((spec) => ({
    file: `e2e/smoke/${spec}.spec.ts`,
    grep: `/${app}/`,
  }));

/** Write Playwright test-list lines to a file, hand its path to `run`, and return the exit code. */
function withTestList(lines, run) {
  const dir = mkdtempSync(join(tmpdir(), 'labs-scoped-e2e-'));
  const list = join(dir, 'tests.txt');
  writeFileSync(list, `${lines.join('\n')}\n`);
  const { status } = run(list);
  rmSync(dir, { recursive: true, force: true });
  return status ?? 1;
}

/** The full smoke, minus `replaced`, whose late run stands in for it. */
function runFullSmoke(why, replaced) {
  console.log(`run-scoped-e2e: ${why}; running full smoke`);
  const smoke = (...args) => spawnSync('npm', ['run', 'test:e2e:smoke', ...args], { stdio: 'inherit' });
  process.exit(
    replaced.length === 0
      ? (smoke().status ?? 1)
      : withTestList(
          replaced.map((file) => `[e2e] › ${file}`),
          (list) => smoke('--', `--test-list-invert=${list}`),
        ),
  );
}

/**
 * Run every entry in one Playwright launch: one dev server check, one browser. One worker, because
 * these specs used to run one after another and some of them measure time.
 */
function runEntries(entries, tests) {
  const { lines, unmatched, count } = scopedTestList(entries, tests);
  if (unmatched.length > 0) {
    console.error(`run-scoped-e2e: no test matches ${unmatched.join(', ')}. Fix APP_SMOKE_SPECS.`);
    process.exit(1);
  }
  if (count === 0) {
    console.log('run-scoped-e2e: nothing left to run: every other test here is quarantined');
    return;
  }
  const countsBySpec = new Map();
  for (const line of lines) {
    const spec = line.split(' › ')[0];
    countsBySpec.set(spec, (countsBySpec.get(spec) ?? 0) + 1);
  }
  const specSummary = [...countsBySpec.entries()]
    .map(([spec, n]) => `  - ${spec} (${n})`)
    .join('\n');
  console.log(`run-scoped-e2e: ${count} tests across ${countsBySpec.size} spec file(s) in one launch:\n${specSummary}`);
  // Quarantined tests run nightly only (docs/FLAKY_TESTS.md § Quarantine policy).
  const flags = ['--project=e2e', `--grep-invert=${QUARANTINE_TAG}`, `--workers=${process.env.LABS_E2E_WORKERS || 1}`];
  const status = withTestList(lines, (list) =>
    spawnSync('npx', ['playwright', 'test', ...flags, `--test-list=${list}`], { stdio: 'inherit' }),
  );
  if (status !== 0) {
    console.error(`run-scoped-e2e: FAILED (${count} tests across ${countsBySpec.size} spec file(s), exit ${status})`);
    process.exit(status);
  }
  console.log(`run-scoped-e2e: passed ${count} tests across ${countsBySpec.size} spec file(s)`);
}

function changedApps(files) {
  const apps = new Set();
  for (const f of files) {
    const m = f.match(/^src\/([^/]+)\//);
    if (m && m[1] !== 'shared') apps.add(m[1]);
  }
  return [...apps];
}

const baseRef = resolveBaseRef(process.argv[2]);
const files = listChangedFiles(baseRef);

if (files.length === 0) runFullSmoke('no changed files', []);

const specs = process.env.CI ? [] : repeatableSpecs(files);
const allTests = specs.length > 0 ? playwrightTests(process.cwd()) : null;
const { late, replaced, tooMany } = allTests
  ? lateSpecs(specs, allTests)
  : { late: [], replaced: [], tooMany: false };
if (tooMany) {
  console.log(`run-scoped-e2e: the changed specs hold more than ${MAX_TEST_RUNS} tests, so they run as normal, not late`);
}
if (late.length > 0) {
  const status = runLate(late);
  if (status !== 0) process.exit(status);
}

if (needsFullE2eSmoke(files)) runFullSmoke('cross-cutting changes', replaced);

const apps = changedApps(files);
if (apps.length === 0) {
  console.log('run-scoped-e2e: no src/<app> changes; skipping e2e');
  process.exit(0);
}

const entries = [];
const knownApps = listApps();
for (const app of apps) {
  const explicit = [...(APP_SMOKE_SPECS[app] ?? []), ...(knownApps.includes(app) ? shellSpecs(app) : [])];
  if (explicit.length === 0) runFullSmoke(`${app} is not an app`, replaced);
  entries.push(...scopedSpecsForApp(app, explicit));
}

const playbackAdjacent = (f) =>
  f.includes('playback') ||
  f.includes('Playback') ||
  f.toLowerCase().includes('vexflow') ||
  f.includes('metronome') ||
  f.includes('Metronome') ||
  f.startsWith('src/shared/components/music/') ||
  f.startsWith('src/shared/notation/') ||
  f.startsWith('src/shared/audio/');
if (files.some(playbackAdjacent)) {
  entries.push('e2e/playback-ui-regressions.spec.ts');
}

console.log(`run-scoped-e2e: apps=${apps.join(',')}`);
runEntries(
  entries.filter((entry) => !replaced.includes(typeof entry === 'string' ? entry : entry.file)),
  allTests ?? playwrightTests(process.cwd()),
);

console.log('run-scoped-e2e: ok');
