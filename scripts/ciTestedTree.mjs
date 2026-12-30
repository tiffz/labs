#!/usr/bin/env node
/**
 * Has a pull request run already passed on exactly the code this push put on main?
 *
 * A squash merge makes a new commit, but when main has not moved since the PR ran, the files are
 * the same ones the PR tested. Measured over the 30 days to 2026-12-18: 29 of 36 main runs re-tested
 * identical code, for 903 of 5,583 runner minutes, and four of those went red on code that had just
 * passed, which held up the deploy.
 *
 * Git's tree hash names the exact contents of every file. ci.yml's `scope` job uploads an artifact
 * called `tested-tree-<hash>` on every PR run. On a push to main it runs this script, which looks
 * for that artifact and then asks whether the run behind it ended green. If so, `scope` sets both
 * test modes to `skip`; `checks` and `build` still run, and the deploy still needs all four jobs.
 *
 * Anything unclear (API error, expired artifact, a fork's run, a red run) answers `tested=false`,
 * and the full tests run.
 *
 * Appends `artifact=` and `tested=` to $GITHUB_OUTPUT. Unit tests: src/shared/ciCost.test.ts.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { githubGet } from './lib/githubGet.mjs';

const CI_WORKFLOW = '.github/workflows/ci.yml';
const DEFAULT_PREFIX = 'tested-tree-';

export const testedTreeArtifact = (tree, prefix = DEFAULT_PREFIX) => `${prefix}${tree}`;

/** Runs worth asking about: the artifact is live and came from this repo, not from a fork. */
export function candidateRunIds(artifacts) {
  return artifacts
    .filter((a) => a.expired === false && a.workflow_run)
    .filter((a) => a.workflow_run.head_repository_id === a.workflow_run.repository_id)
    .map((a) => a.workflow_run.id);
}

/** The artifact is uploaded before the tests finish, so only the run's own verdict counts. */
export function isGreenPullRequestRun(run, workflow = CI_WORKFLOW) {
  return (
    run.path === workflow &&
    run.event === 'pull_request' &&
    run.status === 'completed' &&
    run.conclusion === 'success'
  );
}

/** The green PR run that tested `tree`, or null. `get` is injected so tests need no network. */
export async function findGreenRun({ repo, tree, get, workflow = CI_WORKFLOW, prefix = DEFAULT_PREFIX }) {
  const name = testedTreeArtifact(tree, prefix);
  const { artifacts } = await get(`repos/${repo}/actions/artifacts?name=${name}&per_page=20`);
  for (const id of candidateRunIds(artifacts)) {
    const run = await get(`repos/${repo}/actions/runs/${id}`);
    if (isGreenPullRequestRun(run, workflow)) return run;
  }
  return null;
}

function parseCliArgs(argv) {
  let workflow = CI_WORKFLOW;
  let prefix = DEFAULT_PREFIX;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--workflow' && argv[i + 1]) workflow = argv[++i];
    else if (argv[i] === '--prefix' && argv[i + 1]) prefix = argv[++i];
  }
  return { workflow, prefix };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { workflow, prefix } = parseCliArgs(process.argv.slice(2));
  const tree = execFileSync('git', ['rev-parse', 'HEAD^{tree}'], { encoding: 'utf8' }).trim();
  let tested = false;
  if (process.env.GITHUB_EVENT_NAME === 'push') {
    try {
      const token = process.env.GH_TOKEN;
      const run = await findGreenRun({
        repo: process.env.GITHUB_REPOSITORY,
        tree,
        workflow,
        prefix,
        get: (path) => githubGet(path, { token }),
      });
      tested = run !== null;
      console.log(run ? `Same code passed in ${run.html_url}` : `No green PR run for tree ${tree}`);
    } catch (error) {
      console.log(`::warning::Could not look up tree ${tree}, so the full tests run: ${error.message}`);
    }
  }
  console.log(`tested=${tested}`);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `artifact=${testedTreeArtifact(tree, prefix)}\ntested=${tested}\n`);
  }
}
