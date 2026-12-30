import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
// @ts-expect-error -- plain .mjs script module, no types
import { resolveCiE2eScope } from '../../scripts/ciE2eScope.mjs';
// @ts-expect-error -- plain .mjs script module, no types
import { findGreenRun, testedTreeArtifact } from '../../scripts/ciTestedTree.mjs';
// @ts-expect-error -- plain .mjs script module, no types
import { formatReport, jobMinutes, measure, minutesByWorkflow, minutesPerMerge, withJobs } from '../../scripts/ciMinutes.mjs';
// @ts-expect-error -- plain .mjs script module, no types
import { workflowJobSteps } from '../../scripts/e2eReach.mjs';
// @ts-expect-error -- plain .mjs script module, no types
import { findCoveringAudit } from '../../scripts/nightlyNeeded.mjs';
// @ts-expect-error -- plain .mjs script module, no types
import { workflowProblems } from '../../scripts/workflowCost.mjs';

/**
 * CI must not repeat work, run unbounded, or use a paid runner (docs/CI_PATH_SCOPING.md § Runner
 * budget). The skips matter most: one that fires wrongly deploys code nothing tested, so most of
 * these tests are cases that must NOT skip.
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const WORKFLOWS = path.join(ROOT, '.github/workflows');
const CI = readFileSync(path.join(WORKFLOWS, 'ci.yml'), 'utf8');
const NIGHTLY = readFileSync(path.join(WORKFLOWS, 'nightly-portfolio-audit.yml'), 'utf8');

type Step = { name: string; if: string; run: string };
type Routes = Record<string, unknown>;

/** A fake GitHub API. An unexpected path throws, as a real 404 would. */
const api = (routes: Routes) => async (url: string) => {
  const hit = Object.entries(routes).find(([key]) => url.includes(key));
  if (!hit) throw new Error(`unexpected request: ${url}`);
  return hit[1];
};

/** One job's lines, from `  name:` to the next job. */
function jobText(workflow: string, job: string): string {
  const [, rest] = workflow.split(new RegExp(`^ {2}${job}:$`, 'm'));
  if (rest === undefined) throw new Error(`no job ${job}`);
  return rest.split(/^ {2}[\w-]+:$/m)[0];
}

describe('skipping tests on main: has a pull request passed on this exact code?', () => {
  const artifact = {
    expired: false,
    workflow_run: { id: 7, repository_id: 1, head_repository_id: 1 },
  };
  const green = {
    id: 7,
    path: '.github/workflows/ci.yml',
    event: 'pull_request',
    status: 'completed',
    conclusion: 'success',
  };
  const lookup = (artifacts: unknown[], run: unknown) =>
    findGreenRun({
      repo: 'o/r',
      tree: 'abc',
      get: api({ [`name=${testedTreeArtifact('abc')}&`]: { artifacts }, 'runs/7': run }),
    });

  it('yes, when the run behind the matching artifact ended green', async () => {
    expect(await lookup([artifact], green)).toEqual(green);
  });

  it.each([
    ['nothing tested this code', [], green],
    ['the run failed', [artifact], { ...green, conclusion: 'failure' }],
    ['the run was cancelled', [artifact], { ...green, conclusion: 'cancelled' }],
    ['the run is still going', [artifact], { ...green, status: 'in_progress', conclusion: null }],
    ['the run was not for a pull request', [artifact], { ...green, event: 'push' }],
    ['another workflow used the name', [artifact], { ...green, path: '.github/workflows/x.yml' }],
    ['the artifact expired', [{ ...artifact, expired: true }], green],
    [
      'the run came from a fork',
      [{ ...artifact, workflow_run: { ...artifact.workflow_run, head_repository_id: 2 } }],
      green,
    ],
  ])('no, when %s', async (_why, artifacts, run) => {
    expect(await lookup(artifacts, run)).toBeNull();
  });

  it('supports a separate workflow and artifact prefix without cross-matching ci.yml', async () => {
    const prodWorkflow = '.github/workflows/e2e-prod-build.yml';
    const prodPrefix = 'tested-prod-tree-';
    const prodGreen = { ...green, path: prodWorkflow };
    const hit = await findGreenRun({
      repo: 'o/r',
      tree: 'abc',
      workflow: prodWorkflow,
      prefix: prodPrefix,
      get: api({ [`name=${testedTreeArtifact('abc', prodPrefix)}&`]: { artifacts: [artifact] }, 'runs/7': prodGreen }),
    });
    expect(hit).toEqual(prodGreen);
    const wrongWorkflow = await findGreenRun({
      repo: 'o/r',
      tree: 'abc',
      workflow: prodWorkflow,
      prefix: prodPrefix,
      get: api({ [`name=${testedTreeArtifact('abc', prodPrefix)}&`]: { artifacts: [artifact] }, 'runs/7': green }),
    });
    expect(wrongWorkflow).toBeNull();
  });

  it('answers tested=false when GitHub cannot be reached', () => {
    const out = path.join(mkdtempSync(path.join(tmpdir(), 'ci-cost-')), 'output');
    execFileSync(
      'node',
      [path.join(ROOT, 'scripts/ciTestedTree.mjs'), '--workflow', '.github/workflows/e2e-prod-build.yml', '--prefix', 'tested-prod-tree-'],
      {
        cwd: ROOT,
        env: {
          ...process.env,
          GITHUB_EVENT_NAME: 'push',
          GITHUB_REPOSITORY: 'o/r',
          GITHUB_OUTPUT: out,
          // Replaces fetch before the script loads, so the test needs no network and no waiting.
          NODE_OPTIONS:
            '--import=data:text/javascript,globalThis.fetch=async()=>({ok:false,status:403})',
        },
      },
    );
    expect(readFileSync(out, 'utf8')).toMatch(/^artifact=tested-prod-tree-[0-9a-f]{40}\ntested=false\n$/);
  });
});

describe('ci.yml skips steps, never jobs', () => {
  it.each(['vitest', 'e2e-legs', 'e2e'])('%s always starts, so the deploy can follow it', (job) => {
    // GitHub skips a job when any job above it was skipped. `always()` is the one safe condition.
    const condition = jobText(CI, job).match(/^ {4}if: (.*)$/m)?.[1];
    expect([undefined, 'always()']).toContain(condition);
  });

  it.each([
    ['vitest', 'vitest_mode'],
    ['e2e-legs', 'e2e_mode'],
  ])('every step of %s that does work is off in skip mode', (job, mode) => {
    const steps: Step[] = workflowJobSteps(CI, job);
    expect(steps.length).toBeGreaterThan(4);
    const on = steps.filter(
      (s) =>
        !new RegExp(`needs\\.scope\\.outputs\\.${mode} (!= 'skip'|== 'full'|== 'scoped')`).test(s.if) &&
        !s.name.startsWith('Upload '),
    );
    expect(on.map((s) => s.name)).toEqual([]);
  });

  it('still runs the static checks and the build every time', () => {
    for (const job of ['checks', 'build']) expect(jobText(CI, job)).not.toContain('needs.scope');
  });

  it('skips duplicate react-hooks-ratchet runs on main when the exact tree already passed PR CI', () => {
    const ratchet = jobText(CI, 'react-hooks-ratchet');
    expect(ratchet).toMatch(/^ {4}needs: scope$/m);
    expect(ratchet).toContain("github.event_name != 'push' || needs.scope.outputs.vitest_mode != 'skip'");
  });

  describe('the e2e scope step', () => {
    const steps: Step[] = workflowJobSteps(CI, 'scope');
    const script = steps.find((s) => s.name === 'Detect e2e smoke scope')?.run ?? '';

    it('delegates to scripts/ciE2eScope.mjs', () => {
      expect(script).toContain('node scripts/ciE2eScope.mjs');
      expect(script).toContain('--event');
      expect(script).toContain('--base-ref');
      expect(script).toContain('--tested');
    });

    it.each([
      ['only Markdown', ['docs/a.md', 'src/shared/README.md'], 'skip'],
      ['only CI failure records', ['docs/ci-failures/foo.json'], 'skip'],
      ['agent guidance and git hooks', ['.agents/rules/x.md', '.cursor/rules/x.mdc', '.claude/rules/x.md', '.husky/pre-commit'], 'skip'],
      ['only unit tests', ['src/shared/agentHooks.test.ts', 'src/drums/foo.test.tsx'], 'skip'],
      ['Markdown and one app', ['docs/a.md', 'src/drums/App.tsx'], 'scoped'],
      ['one app plus shared unit test and CI failure record', ['src/stanza/App.tsx', 'src/shared/foo.test.ts', 'docs/ci-failures/foo.json'], 'scoped'],
      ['Markdown and shared code', ['docs/a.md', 'src/shared/x.ts'], 'full'],
      ['a docs file that is data', ['docs/app-quality-tiers.json'], 'full'],
      ['one app plus non-test data file', ['src/drums/App.tsx', 'docs/app-quality-tiers.json'], 'full'],
      ['a workflow', ['.github/workflows/ci.yml'], 'full'],
      ['an unreadable diff', [], 'full'],
    ])('%s', (_what, changed, mode) => {
      expect(resolveCiE2eScope({ event: 'pull_request', changedFiles: changed }).mode).toBe(mode);
    });
  });

  describe('runner-waste guards on companion workflows', () => {
    const PROD_E2E = readFileSync(path.join(WORKFLOWS, 'e2e-prod-build.yml'), 'utf8');
    const CODEQL = readFileSync(path.join(WORKFLOWS, 'codeql.yml'), 'utf8');
    const LIVE_SITE = readFileSync(path.join(WORKFLOWS, 'live-site.yml'), 'utf8');

    it('e2e-prod-build uses shared ciE2eScope.mjs with --push-full and skips exact-tree main pushes', () => {
      expect(PROD_E2E).toContain('ciTestedTree.mjs --workflow .github/workflows/e2e-prod-build.yml --prefix tested-prod-tree-');
      const steps: Step[] = workflowJobSteps(PROD_E2E, 'e2e-prod-build');
      const scope = steps.find((s) => s.name === 'Check whether prod build e2e is needed')?.run ?? '';
      expect(scope).toContain('node scripts/ciE2eScope.mjs');
      expect(scope).toContain('--push-full');
      expect(scope).toContain('--tested');
      expect(resolveCiE2eScope({ event: 'push', tested: true, pushFull: true })).toMatchObject({ run: false, mode: 'skip' });
      expect(resolveCiE2eScope({ event: 'push', tested: false, pushFull: true })).toMatchObject({ run: true, mode: 'full' });
      expect(resolveCiE2eScope({ event: 'pull_request', pushFull: true, changedFiles: ['docs/ci-failures/foo.json'] })).toMatchObject({ run: false, mode: 'skip' });
      expect(resolveCiE2eScope({ event: 'pull_request', pushFull: true, changedFiles: ['src/stanza/App.tsx', 'src/shared/foo.test.ts'] })).toMatchObject({ run: true, mode: 'scoped' });
      expect(resolveCiE2eScope({ event: 'pull_request', pushFull: true, changedFiles: ['src/shared/x.ts'] })).toMatchObject({ run: true, mode: 'full' });
      expect(resolveCiE2eScope({ event: 'pull_request', pushFull: true, changedFiles: ['docs/app-quality-tiers.json'] })).toMatchObject({ run: true, mode: 'full' });
    });

    it('CodeQL scans PRs and weekly schedule without re-scanning every push to main', () => {
      expect(CODEQL).not.toMatch(/^ {2}push:/m);
      expect(CODEQL).toMatch(/^ {2}pull_request:/m);
      expect(CODEQL).toMatch(/^ {2}schedule:/m);
    });

    it('live-site runs only after a successful CI/CD deploy and checks out the deployed sha', () => {
      expect(LIVE_SITE).toContain("github.event.workflow_run.conclusion == 'success'");
      expect(LIVE_SITE).not.toContain("conclusion != 'cancelled'");
      expect(LIVE_SITE).toContain('github.event.workflow_run.head_sha');
    });
  });
});

describe('skipping the nightly: has this commit already passed in full?', () => {
  const now = new Date('2026-12-18T08:15:00Z');
  const run = {
    id: 9,
    head_sha: 'abc',
    event: 'schedule',
    conclusion: 'success',
    created_at: '2026-12-17T08:15:00Z',
  };
  const passed = [{ conclusion: 'success' }, { conclusion: 'success' }];
  const covering = (runs: unknown[], jobs: unknown[] = passed) =>
    findCoveringAudit({
      repo: 'o/r',
      headSha: 'abc',
      now,
      get: api({ 'workflows/': { workflow_runs: runs }, 'runs/9/jobs': { jobs } }),
    });

  it('yes, after a full green run last night', async () => {
    expect(await covering([run])).toEqual(run);
  });

  it.each([
    ['there is no earlier run', [], passed],
    ['it was red', [{ ...run, conclusion: 'failure' }], passed],
    ['it was another commit', [{ ...run, head_sha: 'def' }], passed],
    ['it was over a week ago', [{ ...run, created_at: '2026-12-11T08:00:00Z' }], passed],
    // A skipped night ends green too. Counting it would skip every night after it.
    ['that night was itself skipped', [run], [{ conclusion: 'success' }, { conclusion: 'skipped' }]],
    ['its jobs are unknown', [run], []],
  ])('no, when %s', async (_why, runs, jobs) => {
    expect(await covering(runs, jobs)).toBeNull();
  });

  it('every audit job asks first, and a skipped night reports nothing', () => {
    const names = [...NIGHTLY.split(/^jobs:$/m)[1].matchAll(/^ {2}([\w-]+):$/gm)].map((m) => m[1]);
    const audits = names.filter((n) => n !== 'needed' && n !== 'notify');
    expect(audits.length).toBeGreaterThan(3);
    for (const job of audits) {
      expect(jobText(NIGHTLY, job), job).toMatch(/^ {4}needs: needed$/m);
      expect(jobText(NIGHTLY, job), job).toMatch(/^ {4}if: needs\.needed\.outputs\.run != 'false'$/m);
      expect(jobText(NIGHTLY, 'notify').match(/^ {4}needs: \[(.*)\]$/m)?.[1].split(', ')).toContain(job);
    }
    expect(jobText(NIGHTLY, 'notify')).toMatch(/^ {4}if: .*needs\.needed\.outputs\.run != 'false'$/m);
  });
});

describe('workflowProblems', () => {
  const good = [
    'name: x',
    'on:',
    '  pull_request:',
    '  schedule:',
    "    - cron: '17 * * * *'",
    'concurrency:',
    '  group: x',
    '  cancel-in-progress: true',
    'jobs:',
    '  a:',
    '    runs-on: ubuntu-latest # free',
    '    timeout-minutes: 5',
    '    steps:',
    '      - name: Keep the report',
    '        uses: actions/upload-artifact@v7',
    '        with:',
    '          retention-days: 7',
    '      - run: echo done',
  ].join('\n');

  it('accepts a bounded workflow', () => {
    expect(workflowProblems(good)).toEqual([]);
  });

  it.each([
    ['a paid runner', 'ubuntu-latest # free', 'ubuntu-latest-16-cores', /runs-on is ubuntu-latest-16-cores/],
    ['a runner picked at run time', 'ubuntu-latest # free', '${{ matrix.os }}', /runs-on is \$/],
    ['a runner on several lines', 'runs-on: ubuntu-latest # free', 'runs-on:\n      group: big', /missing or not on one line/],
    ['no timeout', '    timeout-minutes: 5\n', '', /needs timeout-minutes/],
    ['a commented-out timeout', '    timeout-minutes: 5', '    # timeout-minutes: 5', /needs timeout-minutes/],
    ['a step timeout only', '    timeout-minutes: 5\n    steps:', '    steps:\n      - timeout-minutes: 5', /needs timeout-minutes/],
    ['a huge timeout', 'timeout-minutes: 5', 'timeout-minutes: 360', /timeout-minutes is 360/],
    ['an artifact with no expiry', '          retention-days: 7\n', '', /needs retention-days/],
    ['an artifact kept 90 days', 'retention-days: 7', 'retention-days: 90', /retention-days is 90/],
    ['superseded PR runs left going', 'cancel-in-progress: true', 'cancel-in-progress: false', /concurrency/],
    ['a cron every 5 minutes', '17 * * * *', '*/5 * * * *', /more than once an hour/],
    ['a cron twice an hour', '17 * * * *', '0,30 * * * *', /more than once an hour/],
    ['a job it cannot read', '  a:\n', '  a: { runs-on: big }\n', /cannot read/],
  ])('rejects %s', (_what, from, to, message) => {
    expect(good).toContain(from);
    expect(workflowProblems(good.replace(from, to)).join('\n')).toMatch(message);
  });

  describe('a script that pipes into tee', () => {
    const audit = 'npm audit --omit=dev --audit-level=high 2>&1 | tee audit-output.txt';
    /** The weekly audit step with this script, and any extra keys. */
    const step = (script: string[], keys: string[] = []) => [
      '- name: Audit production dependencies',
      '  id: audit',
      '  continue-on-error: true',
      ...keys.map((key) => `  ${key}`),
      '  run: |',
      ...script.map((line) => `    ${line}`),
    ];
    const problems = (lines: string[]) =>
      workflowProblems(good.replace('      - run: echo done', () => lines.map((line) => `      ${line}`).join('\n')));

    it.each([
      ['with pipefail never set', step([audit])],
      ['on one line', [`- run: ${audit}`]],
      ['with the pipe on the next line', step(['npm audit \\', '  | tee audit-output.txt'])],
      ['with tee on the next line', step(['npm audit |', '  tee audit-output.txt'])],
      ['through sudo', step(['curl -f https://example.com/key | sudo tee /etc/key'])],
      ['after a # inside quotes', step(['node report.mjs --title "PR #5" | tee report.md'])],
      ['with pipefail set too late', step([audit, 'set -o pipefail'])],
      ['with pipefail switched off again', step(['set -o pipefail', 'set +o pipefail', audit])],
      ['with pipefail only in a comment', step(['# set -o pipefail', audit])],
      ['under a shell that has no pipefail', step([audit], ['shell: sh'])],
    ])('is rejected %s', (_how, lines) => {
      expect(problems(lines)).toEqual([expect.stringMatching(/pipes into tee.*set -o pipefail/)]);
    });

    it.each([
      ['with pipefail set first', step(['set -o pipefail', audit])],
      ['with pipefail among other options', step(['set -euo pipefail', audit])],
      ['with pipefail on and errexit off', step(['set +e -o pipefail', audit])],
      ['under shell: bash, which GitHub starts with pipefail', step([audit], ['shell: bash'])],
    ])('is accepted %s', (_how, lines) => {
      expect(problems(lines)).toEqual([]);
    });

    it.each([
      ['tee reading a file', step(['tee -a "$GITHUB_STEP_SUMMARY" < report.md'])],
      ['tee after ||', step(['npm audit || tee failed.txt < /dev/null'])],
      ['a pipe in a comment', step([`# ${audit}`, 'npm audit'])],
    ])('is not confused with %s', (_what, lines) => {
      expect(problems(lines)).toEqual([]);
    });
  });

  it('finds every job in the real workflows', () => {
    const files = readdirSync(WORKFLOWS).filter((f) => f.endsWith('.yml'));
    expect(files.length).toBeGreaterThan(8);
    for (const f of files) {
      const text = readFileSync(path.join(WORKFLOWS, f), 'utf8');
      expect(workflowProblems(text), f).toEqual([]);
      // Independent count: without its timeouts, a file must report one problem per job.
      const jobs = text.split(/^jobs:$/m)[1].match(/^ {2}[\w-]+:$/gm) ?? [];
      const bare = text.replace(/^ {4}timeout-minutes:.*\n/gm, '');
      expect(workflowProblems(bare).length, f).toBe(jobs.length);
    }
  });
});

describe('runner minutes', () => {
  const job = (seconds: number, conclusion = 'success') => ({
    conclusion,
    started_at: '2026-12-18T00:00:00Z',
    completed_at: new Date(Date.UTC(2026, 11, 18) + seconds * 1000).toISOString(),
  });

  it('rounds each job up, as the billing page does, and ignores skipped ones', () => {
    expect([1, 60, 61].map((s) => jobMinutes(job(s)))).toEqual([1, 1, 2]);
    expect(jobMinutes(job(300, 'skipped'))).toBe(0);
    expect(jobMinutes({ conclusion: null, started_at: '2026-12-18T00:00:00Z', completed_at: null })).toBe(0);
  });

  it('adds up by workflow, largest first, with Dependabot runs together', () => {
    const rows = minutesByWorkflow([
      { name: 'npm in / - Update #1', event: 'dynamic', jobs: [job(60)] },
      { name: 'npm in / - Update #2', event: 'dynamic', jobs: [job(60)] },
      { name: 'CI/CD', event: 'push', jobs: [job(90), job(600)] },
    ]);
    expect(rows).toEqual([
      { workflow: 'CI/CD', runs: 1, minutes: 12 },
      { workflow: 'Dependabot updates', runs: 2, minutes: 2 },
    ]);
    expect(formatReport({ rows, days: 7, merged: 7, limit: 200 })).toContain(
      '**2 runner minutes per merged pull request** (limit 200): 7 merged in 7 days. 14 minutes in all, $0.08',
    );
  });

  it('counts fewer than 5 merges as 5, so a quiet week passes and a runaway schedule does not', () => {
    expect([0, 2, 5, 10].map((merged) => minutesPerMerge(1000, merged))).toEqual([200, 200, 200, 100]);
    const rows = [{ workflow: 'Nightly', runs: 7, minutes: 1500 }];
    expect(formatReport({ rows, days: 7, merged: 0, limit: 200 })).toContain(
      '**300 runner minutes per merged pull request** (limit 200): 0 merged in 7 days, counted as 5. 1500 minutes in all',
    );
  });

  describe('measure', () => {
    /** One run of 1,500 minutes, and 10 pull requests merged of 40 closed. */
    const github = (incomplete_results = false) => async (url: string) => {
      if (url.startsWith('search/issues'))
        return { incomplete_results, total_count: /is:pr\+merged:2026-12-18T00:00:00Z\.\.2026-12-19T00:00:00Z$/.test(url) ? 10 : 40 };
      if (url.includes('/actions/runs?'))
        return {
          total_count: 1,
          workflow_runs: [{ id: 1, name: 'CI/CD', head_sha: 'abc', check_suite_id: 5, created_at: '2026-12-18T00:00:00Z' }],
        };
      return { total_count: 1, check_runs: [{ ...job(1500 * 60), id: 9, check_suite: { id: 5 } }] };
    };
    const over = async (limit: number | null, get = github()) =>
      measure({ days: 1, until: Date.UTC(2026, 11, 19), limit, get });

    it('judges minutes per merged pull request, not the total and not every closed one', async () => {
      expect(await over(149)).toMatchObject({ over: true });
      expect(await over(150)).toMatchObject({ over: false });
      expect(await over(null)).toMatchObject({ over: false });
      expect((await over(149)).report).toContain('**150 runner minutes per merged pull request** (limit 149): 10 merged');
    });

    it('throws when GitHub counted only some of the pull requests', async () => {
      await expect(over(149, github(true))).rejects.toThrow('only some');
    });
  });

  describe('withJobs', () => {
    const run = (databaseId: number, headSha: string, conclusion = 'success') => ({
      databaseId,
      headSha,
      conclusion,
      checkSuiteId: databaseId * 10,
      workflowName: `w${databaseId}`,
      event: 'push',
    });
    const check = (id: number, suite: number) => ({ ...job(60), id, check_suite: { id: suite } });
    const github = (checks: Record<string, unknown[]>, jobs: Record<string, unknown[]> = {}) => {
      const asked: string[] = [];
      const get = async (url: string) => {
        asked.push(url);
        const [, sha] = /commits\/(\w+)\/check-runs\?filter=all&/.exec(url) ?? [];
        if (sha) return { total_count: checks[sha].length, check_runs: checks[sha] };
        const [, id] = /runs\/(\d+)\/jobs\?filter=all&/.exec(url)!;
        return { total_count: jobs[id].length, jobs: jobs[id] };
      };
      return { get, asked };
    };
    const jobIds = (runs: { jobs: { id: number }[] }[]) => runs.map((r) => r.jobs.map((j) => j.id));

    it('asks once per commit, and gives each run its own jobs and nobody else’s', async () => {
      const { get, asked } = github({ abc: [check(1, 10), check(2, 20), check(3, 10), check(4, 999)] });
      expect(jobIds(await withJobs([run(1, 'abc'), run(2, 'abc')], { get }))).toEqual([[1, 3], [2]]);
      expect(asked).toHaveLength(1);
    });

    it('asks the run itself when its commit lists no checks for it, instead of counting 0', async () => {
      const { get } = github({ abc: [check(1, 10)] }, { 2: [check(7, 0)] });
      expect(jobIds(await withJobs([run(1, 'abc'), run(2, 'abc')], { get }))).toEqual([[1], [7]]);
    });

    it('asks nothing for a skipped run', async () => {
      const { get, asked } = github({});
      expect(jobIds(await withJobs([run(1, 'abc', 'skipped')], { get }))).toEqual([[]]);
      expect(asked).toEqual([]);
    });
  });
});
