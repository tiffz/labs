#!/usr/bin/env node
/**
 * Keep one GitHub issue in step with the quarantined browser tests (e2eQuarantine.mjs): open or
 * update it while there are any, close it when there are none. Run by the nightly; `--dry-run`
 * prints the issue instead.
 */
import { execFileSync } from 'node:child_process';
import { quarantinedTests, quarantineIssue } from './e2eQuarantine.mjs';
import { playwrightTests } from './e2eReach.mjs';

const LABEL = 'e2e-quarantine';
const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8' }).trim();

const { NIGHTLY_OUTCOME, GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID } = process.env;
// The run keeps the traces of whatever failed, so link it.
const nightly = NIGHTLY_OUTCOME
  ? `${NIGHTLY_OUTCOME} (${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID})`
  : 'not run';
const today = new Date().toISOString().slice(0, 10);
const issue = quarantineIssue(quarantinedTests(playwrightTests(process.cwd()), today), nightly);
if (process.argv.includes('--dry-run')) {
  console.log(issue ? `${issue.title}\n\n${issue.body}` : 'No browser test is in quarantine.');
  process.exit(0);
}

// `--label` fails when the label does not exist; create it first.
gh('label', 'create', LABEL, '--force', '--color', 'FBCA04', '--description', 'Browser tests no PR runs until they are fixed');
const open = gh('issue', 'list', '--label', LABEL, '--state', 'open', '--json', 'number', '--jq', '.[0].number // empty');
if (issue && open) gh('issue', 'edit', open, '--title', issue.title, '--body', issue.body);
else if (issue) gh('issue', 'create', '--label', LABEL, '--title', issue.title, '--body', issue.body);
else if (open) gh('issue', 'close', open, '--comment', 'No browser test is in quarantine.');
console.log(issue?.title ?? 'No browser test is in quarantine.');
