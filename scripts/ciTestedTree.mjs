#!/usr/bin/env node
/**
 * Has every test already passed on exactly the code this push put on main?
 *
 * A squash merge makes a new commit, but when main has not moved since the PR ran, the files are
 * the same ones the PR tested. Measured over the 30 days to 2026-12-18: 29 of 36 main runs re-tested
 * identical code, for 903 of 5,583 runner minutes, and four of those went red on code that had just
 * passed, which held up the deploy.
 *
 * Git's tree hash names the exact contents of every file. ci.yml's `scope` job leaves a record of
 * what its run tests: an artifact, whose name says it all.
 *   tested-tree-<tree>-full        every test
 *   tested-tree-<tree>-on-<base>   only what differs from the tree <base>
 * On a push to main this script looks for a record of the new tree. A `full` one settles it. An `on`
 * one counts only if its base is the commit before on main, and that commit passes the same question,
 * and so on back to a `full` record. Without that, a docs PR merged on top of two PRs that nobody
 * tested together would deploy them, since its own green run started no browser.
 *
 * If the answer is yes, the push skips the `checks`, `vitest` and e2e jobs. `build` still runs, since
 * it makes what deploys, and so does the opsec scan, since a squash merge writes a new commit message.
 * `deploy` accepts a skipped job only on this script's `tested=true`.
 *
 * Anything unclear (API error, expired record, a fork's run, a job that is not green) answers
 * `tested=false`, and the full tests run.
 *
 *   node scripts/ciTestedTree.mjs            appends `tested=` to $GITHUB_OUTPUT
 *   node scripts/ciTestedTree.mjs --record   appends `artifact=`, the record's name ('' for none), from
 *                                            $E2E_MODE, $VITEST_MODE and $BASE_REF (the scopes' base)
 * Unit tests: src/shared/ciCost.test.ts.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { githubGet } from './lib/githubGet.mjs';

const CI_WORKFLOW = '.github/workflows/ci.yml';
/** What `deploy` needs. Judged one by one: a PR merges while advisory jobs of its run still go. */
export const NEEDED_JOBS = ['scope', 'checks', 'vitest', 'e2e', 'build'];
/** How far back to follow `on` records. A longer chain just runs the tests. */
const MAX_CHAIN = 20;

const fullRecord = (tree) => `tested-tree-${tree}-full`;
const partRecord = (tree, base) => `tested-tree-${tree}-on-${base}`;

/** The name of the record for a run, or '' when it can prove nothing. */
export function recordName({ tree, base, e2eMode, vitestMode }) {
  if (e2eMode === 'full' && vitestMode === 'full') return fullRecord(tree);
  return base ? partRecord(tree, base) : '';
}

/** The run in this repo (not a fork) that left the record `name` and passed every job, or null. */
async function passedRun({ repo, name, get }) {
  const { artifacts } = await get(`repos/${repo}/actions/artifacts?name=${name}&per_page=20`);
  for (const { expired, created_at: madeAt, workflow_run: from } of artifacts) {
    if (expired !== false || !from || from.head_repository_id !== from.repository_id) continue;
    const run = await get(`repos/${repo}/actions/runs/${from.id}`);
    if (run.path !== CI_WORKFLOW) continue;
    // The record is uploaded before the tests finish, so only the jobs' own results count.
    const { jobs } = await get(`repos/${repo}/actions/runs/${from.id}/jobs?filter=latest&per_page=100`);
    const passed = (job) => jobs.filter((j) => j.name === job).map((j) => j.conclusion).join() === 'success';
    // A record outlives its attempt. "Re-run all jobs" starts `scope` again, and it may scope the run
    // differently, so an older record says nothing about these jobs. "Re-run failed jobs" keeps the
    // start of the old `scope`, and its record. A missing time compares false.
    const scopeStart = jobs.find((j) => j.name === 'scope')?.started_at;
    if (Date.parse(madeAt) >= Date.parse(scopeStart) && NEEDED_JOBS.every(passed)) return run;
  }
  return null;
}

/**
 * The runs that together tested `trees[0]` in full, newest first, or null. `trees` are main's, newest
 * first. `get` is injected so tests need no network.
 */
export async function findCoveringRuns({ repo, trees, get }) {
  const runs = [];
  for (const [i, tree] of trees.entries()) {
    const full = await passedRun({ repo, name: fullRecord(tree), get });
    if (full) return [...runs, full];
    const base = trees[i + 1];
    const part = base && (await passedRun({ repo, name: partRecord(tree, base), get }));
    if (!part) return null;
    runs.push(part);
  }
  return null;
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();

function record() {
  const { E2E_MODE: e2eMode, VITEST_MODE: vitestMode, BASE_REF: baseRef } = process.env;
  const tree = git('rev-parse', 'HEAD^{tree}');
  const base = baseRef ? git('rev-parse', `${baseRef}^{tree}`) : '';
  return `artifact=${recordName({ tree, base, e2eMode, vitestMode })}`;
}

async function lookUp() {
  let runs = null;
  if (process.env.GITHUB_EVENT_NAME === 'push') {
    try {
      runs = await findCoveringRuns({
        repo: process.env.GITHUB_REPOSITORY,
        trees: git('log', '--first-parent', `--max-count=${MAX_CHAIN}`, '--format=%T').split('\n'),
        get: (path) => githubGet(path, { token: process.env.GH_TOKEN }),
      });
      console.log(runs ? `Same code passed in ${runs.map((r) => r.html_url).join(', on top of ')}` : 'Nothing has tested all of this code');
    } catch (error) {
      console.log(`::warning::Could not look up this code, so the full tests run: ${error.message}`);
    }
  }
  return `tested=${runs !== null}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const output = process.argv.includes('--record') ? record() : await lookUp();
  console.log(output);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${output}\n`);
}
