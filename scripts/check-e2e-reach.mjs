#!/usr/bin/env node
/**
 * Every Playwright test must run in CI full mode and nightly.
 *
 * Full mode is what a Dependabot PR, a `src/shared/**` change or a workflow edit gets, so a test it
 * skips is a test no dependency bump ever answers to. Until 2026-12 that was 22 spec files: every
 * `src/<app>/e2e/` spec, plus six root-level `e2e/*.spec.ts` files that ran in no CI job at all.
 *
 * Ground truth comes from Playwright, not from re-implementing its config: `playwright test --list`
 * reports every test it discovers in every project. This script then reads the commands each lane's
 * workflow steps run (following `npm run` into package.json) and applies Playwright's own CLI
 * filter rules to them. It also walks the tree for `*.spec.ts` files Playwright never discovers,
 * since those run nowhere.
 *
 * Exemptions are by tag, per lane, with a reason: `LANE_EXEMPT_TAGS` in `e2eReach.mjs`.
 * Unit tests for the parsing: `src/shared/e2eReach.test.ts`.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { quarantinedTests } from './e2eQuarantine.mjs';
import {
  CI_LANES,
  LANE_EXEMPT_TAGS,
  listSpecFilesOnDisk,
  mergeShards,
  parsePlaywrightArgs,
  playwrightInvocations,
  playwrightTests,
  unreachedByLane,
  workflowJobSteps,
} from './e2eReach.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];

const scripts = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).scripts;
const lanes = CI_LANES.map((lane) => {
  const steps = workflowJobSteps(readFileSync(path.join(ROOT, lane.workflow), 'utf8'), lane.job);
  if (steps === null) {
    failures.push(`${lane.workflow}: job "${lane.job}" not found. Update CI_LANES in scripts/e2eReach.mjs.`);
    return { name: lane.name, invocations: [] };
  }
  const runs = steps.filter((s) => !lane.stepIf || lane.stepIf.test(s.if)).map((s) => s.run);
  const invocations = runs.flatMap((run) => playwrightInvocations(run, scripts));
  if (invocations.length === 0) {
    failures.push(`${lane.name}: no \`playwright test\` command found in ${lane.workflow} job "${lane.job}".`);
  }
  for (const gap of mergeShards(invocations.map(parsePlaywrightArgs)).incomplete) {
    failures.push(`${lane.name}: ${gap}`);
  }
  return { name: lane.name, invocations };
});

const tests = playwrightTests(ROOT);
if (tests.length < 100) {
  failures.push(`playwright --list reported only ${tests.length} tests; expected hundreds. The listing broke, not the lanes.`);
}

const discovered = new Set(tests.map((t) => t.file));
for (const file of listSpecFilesOnDisk(ROOT)) {
  if (!discovered.has(file)) {
    failures.push(`${file}: Playwright never discovers it (outside testMatch, or testIgnore'd), so it runs nowhere.`);
  }
}

for (const [laneName, missed] of Object.entries(unreachedByLane(tests, lanes))) {
  const files = [...new Set(missed.map((t) => `${t.file} [${t.project}]`))].sort();
  for (const file of files) failures.push(`${laneName} never runs ${file}`);
}

// A missed deadline does not fail here: that would turn every PR red on a date. The nightly's issue names it.
for (const q of quarantinedTests(tests, new Date().toISOString().slice(0, 10))) {
  if (q.problem) failures.push(`${q.name} ${q.problem}`);
}

if (failures.length > 0) {
  console.error('check:e2e-reach: some Playwright tests are not reached by CI.\n');
  for (const f of failures) console.error(`  - ${f}`);
  console.error(
    '\nFix the lane (package.json test:e2e:* scripts, the workflow step), not the test. A test that must' +
      ' skip a lane needs a tag in LANE_EXEMPT_TAGS (scripts/e2eReach.mjs) with a reason.',
  );
  process.exit(1);
}

const exempt = Object.entries(LANE_EXEMPT_TAGS).map(([lane, tags]) => `${lane}: ${Object.keys(tags).join(', ')}`);
console.log(
  `check:e2e-reach: ${tests.length} tests in ${discovered.size} files reached by ${lanes.map((l) => l.name).join(' and ')}` +
    ` (exempt by tag: ${exempt.join('; ')})`,
);
