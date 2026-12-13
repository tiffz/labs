#!/usr/bin/env node
/**
 * Whether anyone will look at this CI run's result.
 *
 * An advisory check writes its failures down only when nobody is watching (docs/CI_CHECK_VALUE.md
 * § The solo rule). Two kinds of run qualify:
 * - a push to main, and
 * - a Dependabot pull request. dependabot-auto-merge.yml arms those with GITHUB_TOKEN, so they merge
 *   on green required checks with no one looking, and the merge itself starts no workflow on main
 *   (GitHub does not run workflows for GITHUB_TOKEN pushes). Their PR run is the only one there is.
 *
 * Only a push to main may close the issue (`closesIssue`). The failures this catches can come and go
 * between runs, so one lucky green Dependabot run must not mark them fixed.
 *
 * In a workflow: `node scripts/ciUnattendedRun.mjs` appends `unattended`, `closes_issue` and
 * `where` to $GITHUB_OUTPUT. Unit tests: src/shared/ciUnattendedRun.test.ts.
 */
import { appendFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export function unattendedRun({ eventName, ref, sha, event }) {
  if (eventName === 'push' && ref === 'refs/heads/main') {
    return { unattended: true, closesIssue: true, where: `main at ${sha}` };
  }
  const pr = event?.pull_request;
  if (eventName === 'pull_request' && pr?.user?.login === 'dependabot[bot]') {
    return {
      unattended: true,
      closesIssue: false,
      where: `Dependabot PR #${pr.number}, which merges itself on green required checks`,
    };
  }
  return { unattended: false, closesIssue: false, where: '' };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const eventPath = process.env.GITHUB_EVENT_PATH;
  const result = unattendedRun({
    eventName: process.env.GITHUB_EVENT_NAME,
    ref: process.env.GITHUB_REF,
    sha: process.env.GITHUB_SHA,
    event: eventPath ? JSON.parse(readFileSync(eventPath, 'utf8')) : {},
  });
  console.log(`unattended=${result.unattended}${result.where ? ` (${result.where})` : ''}`);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `unattended=${result.unattended}\ncloses_issue=${result.closesIssue}\nwhere=${result.where}\n`,
    );
  }
}
