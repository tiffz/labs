#!/usr/bin/env node
/**
 * Should tonight's portfolio audit run, or did it already pass on this commit?
 *
 * In the 30 days to 2026-12-18, 17 of 30 nightlies ran on the commit the night before had passed:
 * 718 of 5,583 runner minutes. Every job in the audit reads the checkout, Lighthouse included (it
 * builds and serves the site itself), so an unchanged commit gives the same answer.
 *
 * Run unless a scheduled audit of this commit passed in full within MAX_AGE_DAYS. The age limit
 * keeps a weekly run in quiet stretches, for drift the commit does not show: npm, browsers, the
 * runner image. "In full" means every job succeeded. A skipped night also ends green, so without
 * that test one real pass would excuse every night after it.
 *
 * A red audit never counts, so a failing nightly keeps running and its issue stays honest. If the
 * history cannot be read, the audit runs.
 *
 * Appends `run=` to $GITHUB_OUTPUT. Unit tests: src/shared/ciCost.test.ts.
 */
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { githubGet } from './lib/githubGet.mjs';

export const MAX_AGE_DAYS = 7;
const WORKFLOW = 'nightly-portfolio-audit.yml';

/** Scheduled green runs of this commit that are recent enough to stand in for tonight's. */
export function recentGreenRuns({ runs, headSha, now }) {
  const oldest = now.getTime() - MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
  return runs.filter(
    (r) =>
      r.head_sha === headSha &&
      r.event === 'schedule' &&
      r.conclusion === 'success' &&
      new Date(r.created_at).getTime() > oldest,
  );
}

export const ranInFull = (jobs) => jobs.length > 0 && jobs.every((j) => j.conclusion === 'success');

/** The full green audit that covers `headSha`, or null. */
export async function findCoveringAudit({ repo, headSha, now, get }) {
  const { workflow_runs: runs } = await get(
    `repos/${repo}/actions/workflows/${WORKFLOW}/runs?head_sha=${headSha}&per_page=30`,
  );
  for (const run of recentGreenRuns({ runs, headSha, now })) {
    const { jobs } = await get(`repos/${repo}/actions/runs/${run.id}/jobs?per_page=100`);
    if (ranInFull(jobs)) return run;
  }
  return null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let run = true;
  if (process.env.GITHUB_EVENT_NAME === 'schedule') {
    try {
      const token = process.env.GH_TOKEN;
      const covering = await findCoveringAudit({
        repo: process.env.GITHUB_REPOSITORY,
        headSha: process.env.GITHUB_SHA,
        now: new Date(),
        get: (path) => githubGet(path, { token }),
      });
      run = covering === null;
      if (covering) console.log(`::notice::Skipped: this commit passed in full in ${covering.html_url}`);
    } catch (error) {
      console.log(`::warning::Could not read past audits, so this one runs: ${error.message}`);
    }
  }
  console.log(`run=${run}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `run=${run}\n`);
}
