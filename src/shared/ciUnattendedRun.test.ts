import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
// @ts-expect-error -- plain .mjs script module, no types
import { unattendedRun } from '../../scripts/ciUnattendedRun.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = path.join(ROOT, 'scripts/ciUnattendedRun.mjs');

/**
 * Which CI runs write an advisory failure down. #341, a Dependabot bump, turned the production-build
 * lane red and merged with nothing filed: the lane filed only for pushes to main, and a Dependabot
 * merge starts no run on main at all.
 */
const dependabotPr = { pull_request: { number: 341, user: { login: 'dependabot[bot]' } } };
const humanPr = { pull_request: { number: 343, user: { login: 'tiffz' } } };

describe('unattendedRun', () => {
  it('counts a push to main and a Dependabot PR, and nothing else', () => {
    expect(unattendedRun({ eventName: 'push', ref: 'refs/heads/main', sha: 'abc1234', event: {} })).toEqual({
      unattended: true,
      closesIssue: true,
      where: 'main at abc1234',
    });
    expect(unattendedRun({ eventName: 'pull_request', ref: 'refs/pull/341/merge', event: dependabotPr })).toEqual({
      unattended: true,
      closesIssue: false,
      where: 'Dependabot PR #341, which merges itself on green required checks',
    });

    expect(unattendedRun({ eventName: 'pull_request', ref: 'refs/pull/343/merge', event: humanPr }).unattended).toBe(false);
    expect(unattendedRun({ eventName: 'push', ref: 'refs/heads/feature', event: {} }).unattended).toBe(false);
    expect(unattendedRun({ eventName: 'workflow_dispatch', ref: 'refs/heads/main', event: {} }).unattended).toBe(false);
    expect(unattendedRun({ eventName: 'pull_request', ref: 'refs/pull/1/merge', event: {} }).unattended).toBe(false);
  });

  it('lets only a green push to main close the issue, never a green Dependabot PR', () => {
    // The lane's Stanza failures come and go between runs, so one lucky green PR run must not mark
    // them fixed. A Dependabot PR files and comments; main decides when it is fixed.
    expect(unattendedRun({ eventName: 'pull_request', ref: 'refs/pull/341/merge', event: dependabotPr }).closesIssue).toBe(false);
    expect(unattendedRun({ eventName: 'pull_request', ref: 'refs/pull/343/merge', event: humanPr }).closesIssue).toBe(false);
    expect(unattendedRun({ eventName: 'push', ref: 'refs/heads/main', sha: 'abc1234', event: {} }).closesIssue).toBe(true);
  });

  it('writes the answer to GITHUB_OUTPUT the way the workflow reads it', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'ci-unattended-'));
    const run = (eventName: string, payload: object) => {
      const eventPath = path.join(dir, `${eventName}-${Math.random()}.json`);
      const outPath = path.join(dir, `out-${Math.random()}`);
      writeFileSync(eventPath, JSON.stringify(payload));
      writeFileSync(outPath, '');
      execFileSync('node', [SCRIPT], {
        env: { ...process.env, GITHUB_EVENT_NAME: eventName, GITHUB_REF: 'refs/pull/9/merge', GITHUB_EVENT_PATH: eventPath, GITHUB_OUTPUT: outPath },
      });
      return readFileSync(outPath, 'utf8');
    };
    expect(run('pull_request', dependabotPr)).toMatch(/^unattended=true\ncloses_issue=false\nwhere=Dependabot PR #341/);
    expect(run('pull_request', humanPr)).toBe('unattended=false\ncloses_issue=false\nwhere=\n');
  });

  it('is what the production-build lane files and closes its issue on', () => {
    // Structural, and says so: the step ids and conditions below are how the workflow consumes the
    // script. Renaming the step or reverting a condition to "push to main only" fails here.
    const yml = readFileSync(path.join(ROOT, '.github/workflows/e2e-prod-build.yml'), 'utf8');
    expect(yml).toMatch(/- name: Is anyone watching this run\n\s+id: watch\n\s+run: node scripts\/ciUnattendedRun\.mjs\n/);
    expect(yml).toMatch(/- name: File an issue when red and unwatched\n\s+if: failure\(\) && steps\.watch\.outputs\.unattended == 'true'\n/);
    expect(yml).toMatch(/- name: Close the issue when green on main\n\s+if: success\(\) && steps\.watch\.outputs\.closes_issue == 'true'\n/);
    // A newer push must not cancel the lane on main; ci.yml still cancels its own main runs, which
    // is what keeps an older run from deploying over a newer one.
    expect(yml).toMatch(/cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}/);
    // Required status checks must never use paths-ignore (would hang Markdown-only PRs forever).
    expect(yml).not.toMatch(/^\s*paths-ignore:/m);
    expect(yml).toMatch(/id: scope/);
  });
});
