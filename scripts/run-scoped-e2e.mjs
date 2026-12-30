#!/usr/bin/env node
/**
 * Run Playwright smokes scoped to apps changed vs merge base.
 * Usage: node scripts/run-scoped-e2e.mjs [base-ref]
 * Default base: origin/main or HEAD~1
 *
 * CI push: must pass "${{ github.event.before }}" — bare default on main = empty diff = full smoke.
 * Guard: src/shared/ciScopeGuardrails.test.ts
 */
import { execSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { QUARANTINE_TAG } from './e2eQuarantine.mjs';
import { playwrightTests } from './e2eReach.mjs';
import { listApps } from './lib/appPages.mjs';
import { listChangedFiles, needsFullE2eSmoke, resolveBaseRef } from './lib/changedFiles.mjs';
import { scopedSpecsForApp, scopedTestList } from './scopedE2eSpecs.mjs';

/**
 * Extra specs per app; an app without any needs no row. Every app gets its `e2e/smoke/<app>-*.spec.ts`
 * files (scopedE2eSpecs.mjs), its boot test and its phone check. List only cross-app specs, greps,
 * and `src/<app>/e2e` specs here.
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
    'src/drums/e2e/drums-init.spec.ts',
    'src/drums/e2e/drums-interaction.spec.ts',
  ],
  stanza: [
    'e2e/smoke/drive-sync-merge-guards.spec.ts',
    'e2e/smoke/layout-heuristics-stanza.spec.ts',
    'e2e/smoke/scroll-sanity-stanza.spec.ts',
  ],
  words: [
    'e2e/smoke/layout-heuristics-words.spec.ts',
    'e2e/smoke/words-dictionary-wait.spec.ts',
    'src/words/e2e/words-init.spec.ts',
  ],
  chords: [
    'e2e/smoke/layout-heuristics-chords.spec.ts',
    'src/chords/e2e/chords-init.spec.ts',
  ],
  story: [
    'src/story/e2e/story-init.spec.ts',
    'src/story/e2e/story-generation.spec.ts',
  ],
  zinebox: [
    'e2e/smoke/drive-sync-merge-guards.spec.ts',
    'e2e/smoke/layout-heuristics-zinebox.spec.ts',
  ],
  lyrefly: ['e2e/smoke/drive-sync-merge-guards.spec.ts'],
  palette: ['e2e/smoke/palettegen.spec.ts'],
  scrapboard: ['e2e/smoke/scrapboard.spec.ts'],
  muscle: [
    'e2e/smoke/layout-heuristics-muscle.spec.ts',
    'e2e/smoke/muscle-boot.spec.ts',
  ],
  cats: [
    'src/cats/e2e/cats-init.spec.ts',
    'src/cats/e2e/cats-interactions.spec.ts',
    'src/cats/e2e/cats-furniture.spec.ts',
    'src/cats/e2e/cats-cheek-pounce.spec.ts',
    'src/cats/e2e/cats-overhaul-flag.spec.ts',
    'src/cats/overhaul/e2e/cats-story.spec.ts',
    'src/cats/overhaul/e2e/cats-artlab.spec.ts',
    'src/cats/overhaul/e2e/cats-interactions.spec.ts',
    'src/cats/overhaul/e2e/cats-furniture.spec.ts',
    'src/cats/overhaul/e2e/cats-cheek-pounce.spec.ts',
  ],
  corp: ['src/corp/e2e/wontfix.spec.ts'],
  forms: [
    'src/forms/e2e/forms-init.spec.ts',
    'e2e/smoke/forms-intersection-lines.spec.ts',
  ],
  melodia: [
    'e2e/smoke/layout-heuristics-melodia.spec.ts',
    'e2e/smoke/melodia-lesson.spec.ts',
  ],
  pitch: ['src/pitch/e2e/pitch-init.spec.ts'],
  ui: ['src/ui/e2e/ui-init.spec.ts'],
  zines: ['src/zines/e2e/zines-init.spec.ts'],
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

/**
 * Run every entry in one Playwright launch: one dev server check, one browser. One worker, because
 * these specs used to run one after another and some of them measure time.
 */
function runEntries(entries) {
  const { lines, unmatched, count } = scopedTestList(entries, playwrightTests(process.cwd()));
  if (unmatched.length > 0) {
    console.error(`run-scoped-e2e: no test matches ${unmatched.join(', ')}. Fix APP_SMOKE_SPECS.`);
    process.exit(1);
  }
  if (count === 0) {
    console.log('run-scoped-e2e: every test here is quarantined');
    return;
  }
  const dir = mkdtempSync(join(tmpdir(), 'labs-scoped-e2e-'));
  const list = join(dir, 'tests.txt');
  writeFileSync(list, `${lines.join('\n')}\n`);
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
  const { status } = spawnSync('npx', ['playwright', 'test', ...flags, `--test-list=${list}`], { stdio: 'inherit' });
  rmSync(dir, { recursive: true, force: true });
  if (status !== 0) {
    console.error(`run-scoped-e2e: FAILED (${count} tests across ${countsBySpec.size} spec file(s), exit ${status ?? 1})`);
    process.exit(status ?? 1);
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

if (files.length === 0) {
  console.log('run-scoped-e2e: no changed files; running full smoke');
  execSync('npm run test:e2e:smoke', { stdio: 'inherit' });
  process.exit(0);
}

if (needsFullE2eSmoke(files)) {
  console.log('run-scoped-e2e: cross-cutting changes; running full smoke');
  execSync('npm run test:e2e:smoke', { stdio: 'inherit' });
  process.exit(0);
}

const apps = changedApps(files);
if (apps.length === 0) {
  console.log('run-scoped-e2e: no src/<app> changes; skipping e2e');
  process.exit(0);
}

const entries = [];
const knownApps = listApps();
for (const app of apps) {
  const explicit = APP_SMOKE_SPECS[app] ?? [];
  if (knownApps.includes(app)) explicit.push(...shellSpecs(app));
  if (explicit.length === 0) {
    console.log(`run-scoped-e2e: ${app} is not an app; running full smoke`);
    execSync('npm run test:e2e:smoke', { stdio: 'inherit' });
    process.exit(0);
  }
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
runEntries(entries);

console.log('run-scoped-e2e: ok');
