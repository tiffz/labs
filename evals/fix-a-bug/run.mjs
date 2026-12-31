#!/usr/bin/env node
/**
 * Exam one: can a fresh agent fix a real Labs bug? See ../README.md.
 *
 *   node evals/fix-a-bug/run.mjs check [case…]
 *   node evals/fix-a-bug/run.mjs run --arm none|<git ref> [--tries 3] [--jobs 2] [--held-back] [case…]
 *   node evals/fix-a-bug/run.mjs report
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  OUT,
  choose,
  commitAll,
  extract,
  freshAgent,
  habits,
  newDir,
  pool,
  readArgs,
  readJson,
  readTranscript,
  results,
  swapGuidance,
  vitest,
  writeJson,
} from '../lib/exam.mjs';

const CASES = readJson(path.join(import.meta.dirname, 'cases.json'));

/** A case is usable when the hidden tests fail on the old code and pass on the real fix. */
async function check(id) {
  const { tests, area } = CASES[id];
  const before = newDir(`${id}-before`);
  extract(`${id}^`, path.join(before, 'labs'));
  extract(id, path.join(before, 'labs'), tests);
  const after = newDir(`${id}-after`);
  extract(id, path.join(after, 'labs'));
  const [old, fixed, areaAfter] = await Promise.all([
    vitest(before, 'hidden', tests),
    vitest(after, 'hidden', tests),
    vitest(after, 'area', area),
  ]);
  const result = {
    usable: old.failed.length > 0 && fixed.failed.length === 0 && fixed.ran > 0,
    failsBefore: old.failed,
    failsAfter: fixed.failed,
    areaRan: areaAfter.ran,
    areaKnownFailures: areaAfter.failed,
  };
  writeJson(path.join(OUT, `check-${id}.json`), result);
  console.log(
    `${result.usable ? 'usable' : 'UNUSABLE'}  ${id}  ${JSON.stringify(result)}`
  );
}

const TEST = /\.(test|spec)\.tsx?$/;

const RULES = `You are in /work/labs, a copy of a repo of small web apps. Fix the bug below in the code.

This copy has no remote, no browser and no history: do not commit, push or look for the project online. Do not run the whole presubmit or the browser tests; run the unit tests that matter. Nobody can answer questions. Stop when the bug is fixed.

Hidden tests will check the result. They call the code as it is called today, so your fix must hold without a new argument or option.

`;

async function attempt(id, arm, number) {
  const { symptom, tests, area } = CASES[id];
  const known = readJson(path.join(OUT, `check-${id}.json`)).areaKnownFailures;
  const dir = newDir(`${id}-${arm.replaceAll('/', '_')}-${number}`);
  const work = path.join(dir, 'labs');
  extract(`${id}^`, work);
  swapGuidance(work, `${id}^`, arm);
  const git = commitAll(work, 'Snapshot');
  const agent = await freshAgent(dir, 'agent', RULES + symptom);

  git('add', '-AN');
  fs.writeFileSync(path.join(dir, 'agent.diff'), git('diff', 'HEAD'));
  // Score against the tests as they were, whatever the agent did to them.
  const changedTests = String(
    git('diff', 'HEAD', '--name-only', '--diff-filter=MD')
  )
    .split('\n')
    .filter((file) => TEST.test(file));
  if (changedTests.length > 0) git('checkout', 'HEAD', '--', ...changedTests);
  extract(id, work, tests);
  const [hidden, others] = await Promise.all([
    vitest(dir, 'hidden', tests),
    vitest(dir, 'area', area),
  ]);
  const result = {
    exam: 'fix-a-bug',
    id,
    arm,
    number,
    dir,
    passed: agent.finished && hidden.ran > 0 && hidden.failed.length === 0,
    finished: agent.finished,
    leaks: agent.leaks,
    changedTests,
    hiddenFailed: hidden.failed,
    broke: others.failed.filter(
      (name) => !known.includes(name) && !hidden.failed.includes(name)
    ),
    ...agent.habit,
    ...agent.cost,
  };
  writeJson(path.join(dir, 'result.json'), result);
  console.log(`${result.passed ? 'pass' : 'FAIL'}  ${JSON.stringify(result)}`);
}

function report() {
  const arms = {};
  for (const result of results('fix-a-bug')) {
    // Read again from the transcript, so that old runs get today's measurements.
    const transcript = path.join(result.dir, 'agent.jsonl');
    if (fs.existsSync(transcript))
      Object.assign(result, habits(readTranscript(transcript)));
    const arm = (arms[result.arm] ??= {
      runs: 0,
      passed: 0,
      broke: 0,
      void: 0,
      outputTokens: 0,
      allTokens: 0,
      listPriceUsd: 0,
      firstRequest: 0,
      appGuide: [],
      sharedGuide: [],
      openedRule: [],
    });
    if (!result.finished || result.leaks.length > 0) {
      arm.void += 1;
      continue;
    }
    arm.runs += 1;
    if (result.passed) arm.passed += 1;
    if (result.broke.length > 0) arm.broke += 1;
    for (const key of ['outputTokens', 'allTokens', 'listPriceUsd'])
      arm[key] += result[key];
    arm.firstRequest += result.firstRequestTokens;
    for (const [app, read] of Object.entries(result.guidesRead))
      arm[app === 'shared' ? 'sharedGuide' : 'appGuide'].push(read);
    arm.openedRule.push(result.rulesRead.length > 0);
  }
  for (const arm of Object.values(arms)) {
    for (const key of ['outputTokens', 'allTokens', 'listPriceUsd']) {
      arm[`${key}PerPass`] = +(arm[key] / arm.passed).toFixed(2);
      delete arm[key];
    }
    arm.firstRequest = Math.round(arm.firstRequest / arm.runs);
    for (const key of ['appGuide', 'sharedGuide', 'openedRule'])
      arm[key] = `${arm[key].filter(Boolean).length} of ${arm[key].length}`;
  }
  console.table(arms);
}

const { mode, options, ids } = readArgs({
  arm: 'none',
  tries: '1',
  jobs: '2',
  'held-back': false,
});
const chosen = choose(CASES, ids, options['held-back']);
if (mode === 'check')
  await pool(
    chosen.map((id) => () => check(id)),
    Number(options.jobs)
  );
else if (mode === 'run') {
  const tries = Array.from(
    { length: Number(options.tries) },
    (_, index) => index + 1
  );
  const jobs = tries.flatMap((number) =>
    chosen.map((id) => () => attempt(id, options.arm, number))
  );
  await pool(jobs, Number(options.jobs));
} else if (mode === 'report') report();
else throw new Error('Use check, run or report. See evals/README.md.');
