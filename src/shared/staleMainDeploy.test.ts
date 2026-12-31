import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
// @ts-expect-error -- plain .mjs script module, no types
import { workflowJobSteps } from '../../scripts/e2eReach.mjs';
// @ts-expect-error -- plain .mjs script module, no types
import { staleMainDecision } from '../../scripts/staleMainDeploy.mjs';

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..'
);
const SCRIPT = path.join(ROOT, 'scripts/staleMainDeploy.mjs');
const WORKFLOW = readFileSync(
  path.join(ROOT, '.github/workflows/deploy-stale-main.yml'),
  'utf8'
);
const CI = readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');
const LIVE_SITE = readFileSync(
  path.join(ROOT, '.github/workflows/live-site.yml'),
  'utf8'
);

/**
 * A Dependabot merge starts no workflow on main, so it never deploys (#362, wrangler). The hourly
 * deploy-stale-main.yml dispatches CI/CD for an undeployed head, and must neither loop on a red
 * main nor read "no deployment found" as "deployed".
 */
const done = (event: string, conclusion: string) => ({
  event,
  status: 'completed',
  conclusion,
});

describe('staleMainDecision', () => {
  it('dispatches when nothing has tried to deploy head', () => {
    expect(
      staleMainDecision({ headSha: 'b', deployedSha: 'a', runs: [] })
    ).toBe('dispatch');
  });

  it('does nothing once head is live', () => {
    expect(
      staleMainDecision({ headSha: 'a', deployedSha: 'a', runs: [] })
    ).toBe('deployed');
  });

  it('reads "no deployment found" as not deployed, never as deployed', () => {
    expect(
      staleMainDecision({ headSha: 'a', deployedSha: null, runs: [] })
    ).toBe('dispatch');
  });

  it('waits for a run already in flight instead of starting a second', () => {
    const runs = [
      { event: 'workflow_dispatch', status: 'in_progress', conclusion: null },
    ];
    expect(staleMainDecision({ headSha: 'b', deployedSha: 'a', runs })).toBe(
      'wait'
    );
  });

  it('never dispatches twice for one sha: a red dispatched run is written down instead', () => {
    expect(
      staleMainDecision({
        headSha: 'b',
        deployedSha: 'a',
        runs: [done('workflow_dispatch', 'failure')],
      })
    ).toBe('failed');
  });

  // A job that runs out of time ends `cancelled`.
  it.each([
    ['a red push run is written down: it stopped the deploy', [done('push', 'failure')], 'failed'],
    ['a green push run deployed head, so someone rolled back', [done('push', 'success')], 'watched'],
    ['a cancelled push run gets one more try', [done('push', 'cancelled')], 'dispatch'],
    ['and only one', [done('push', 'cancelled'), done('workflow_dispatch', 'cancelled')], 'failed'],
  ])('%s', (_why, runs, decision) => {
    expect(staleMainDecision({ headSha: 'b', deployedSha: 'a', runs })).toBe(
      decision
    );
  });

  it('writes the decision to GITHUB_OUTPUT the way the workflow reads it', () => {
    const out = path.join(
      mkdtempSync(path.join(tmpdir(), 'stale-main-')),
      'out'
    );
    writeFileSync(out, '');
    execFileSync('node', [SCRIPT], {
      env: {
        ...process.env,
        HEAD_SHA: 'b',
        DEPLOYED_SHA: '',
        RUNS_JSON: '[]',
        GITHUB_OUTPUT: out,
      },
    });
    expect(readFileSync(out, 'utf8')).toBe('decision=dispatch\n');
  });
});

describe('stale-main wiring', () => {
  it('lets a dispatched run on main deploy, and nothing else new', () => {
    expect(CI).toMatch(/^ {2}workflow_dispatch:/m);
    // ciCost.test.ts works out the whole condition; this pins the two events.
    expect(CI).toMatch(
      /github\.ref == 'refs\/heads\/main'\n\s+&& \(github\.event_name == 'push' \|\| github\.event_name == 'workflow_dispatch'\)/
    );
  });

  it('dispatches ci.yml only on the decision, and files an issue on a failed one', () => {
    expect(WORKFLOW).toContain('node scripts/staleMainDeploy.mjs');
    expect(WORKFLOW).toMatch(
      /if: steps\.decide\.outputs\.decision == 'dispatch'\n\s+run: gh workflow run ci\.yml --ref main/
    );
    expect(WORKFLOW).toMatch(
      /if: steps\.decide\.outputs\.decision == 'failed'/
    );
  });

  it('files one issue, then one comment per commit, not one per hour', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'stale-main-'));
    const said = path.join(dir, 'said');
    // Stands in for GitHub: the issue is whatever `create` and `comment` wrote.
    writeFileSync(
      path.join(dir, 'gh'),
      `#!/bin/sh
case "$1 $2" in
  "api repos/o/r/commits/main") echo "$MAIN" ;;
  "issue list") test -f "${said}" && echo 7 || true ;;
  "issue view") cat "${said}" ;;
  "issue create" | "issue comment") echo "$2 $*" >> "${said}" ;;
esac
`,
      { mode: 0o755 }
    );
    const { run } = workflowJobSteps(WORKFLOW, 'check').find(
      (s: { name: string }) => s.name === 'Write a failed deploy down'
    );
    const hour = (HEAD: string, MAIN = HEAD) =>
      spawnSync('bash', ['-e', '-c', run], {
        env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, HEAD, MAIN, GH_REPO: 'o/r', RUN_URL: 'url' },
      }).status;
    // main moved after the decision: the newer push has its own run.
    expect(hour('aaa', 'bbb')).toBe(0);
    expect(existsSync(said)).toBe(false);
    expect([hour('aaa'), hour('aaa'), hour('bbb'), hour('bbb')]).toEqual([1, 0, 1, 0]);
    expect(readFileSync(said, 'utf8').match(/^(create|comment) /gm)).toEqual(['create ', 'comment ']);
  });

  it('runs the live-site check after a dispatched deploy too', () => {
    expect(LIVE_SITE).toContain(
      'contains(fromJSON(\'["push","workflow_dispatch"]\'), github.event.workflow_run.event)'
    );
  });
});
