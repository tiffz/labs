import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
// @ts-expect-error -- plain .mjs script module, no types
import { resolveCiE2eScope } from '../../scripts/ciE2eScope.mjs';
// @ts-expect-error -- plain .mjs script module, no types
import { NEEDED_JOBS, recordName } from '../../scripts/ciTestedTree.mjs';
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

/** Runs one of the `scope` job's scripts as ci.yml does, and returns what it hands to the next job. */
function scopeOutput(script: string, args: string[], cwd = ROOT): string {
  const out = path.join(mkdtempSync(path.join(tmpdir(), 'ci-cost-')), 'output');
  execFileSync('node', [path.join(ROOT, 'scripts', script), ...args], { cwd, env: { ...process.env, GITHUB_OUTPUT: out } });
  return readFileSync(out, 'utf8').trim();
}

describe('skipping tests on main: has every test already passed on this exact code?', () => {
  /** One earlier CI run of `commit`. Without `on`, it tested everything. */
  type Past = { commit: string; on?: string; jobs?: Record<string, string>; path?: string; fork?: boolean; expired?: boolean; recordAt?: string | null; scopeAt?: string | null };

  /**
   * Runs the real script in a small repo whose main has the commits `main`, oldest first, against a
   * fake GitHub that remembers `past`. The fake is set up before the script loads.
   */
  function answer(main: string[], past: Past[] | 'unreachable', event = 'push') {
    const dir = mkdtempSync(path.join(tmpdir(), 'ci-cost-'));
    const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
    git('init', '-q', '-b', 'main');
    const trees: Record<string, string> = {};
    for (const commit of main) {
      const who = ['-c', 'user.name=t', '-c', 'user.email=t@example.com'];
      writeFileSync(path.join(dir, 'file'), commit);
      git('add', 'file');
      git(...who, 'commit', '-q', '-m', commit);
      trees[commit] = git('rev-parse', 'HEAD^{tree}');
    }
    const runs = (past === 'unreachable' ? [] : past).map((run) => ({
      ...run,
      name: recordName({
        tree: trees[run.commit],
        base: run.on && trees[run.on],
        e2eMode: run.on ? 'skip' : 'full',
        vitestMode: 'full',
      }),
      jobs: Object.entries({ ...Object.fromEntries(NEEDED_JOBS.map((job: string) => [job, 'success'])), ...run.jobs }).map(
        ([name, conclusion]) => ({
          name,
          conclusion: conclusion === 'going' ? null : conclusion,
          started_at: name === 'scope' && 'scopeAt' in run ? run.scopeAt : '2026-12-30T07:15:30Z',
        }),
      ),
    }));
    const github = `
      const runs = ${JSON.stringify(runs)};
      globalThis.fetch = async (url) => {
        const id = Number(/runs\\/(\\d+)/.exec(url)?.[1]);
        const run = runs[id];
        const json = async () => url.includes('/jobs')
          ? { jobs: run.jobs }
          : run
            ? { id, html_url: 'run ' + id, path: run.path ?? '.github/workflows/ci.yml', event: 'pull_request',
                status: 'completed', conclusion: 'success' }
            : { artifacts: runs.map((r, i) => ({ r, i })).filter(({ r }) => r.name.startsWith(/name=([^&]*)/.exec(url)[1])).map(({ r, i }) => ({
                expired: r.expired ?? false,
                created_at: 'recordAt' in r ? r.recordAt : '2026-12-30T07:15:38Z',
                workflow_run: { id: i, repository_id: 1, head_repository_id: r.fork ? 2 : 1 } })) };
        return { ok: ${past !== 'unreachable'}, status: 403, json };
      };`;
    const out = path.join(dir, 'output');
    execFileSync('node', [path.join(ROOT, 'scripts/ciTestedTree.mjs')], {
      cwd: dir,
      env: {
        ...process.env,
        GITHUB_EVENT_NAME: event,
        GITHUB_REPOSITORY: 'o/r',
        GITHUB_OUTPUT: out,
        NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(github)}`,
      },
    });
    return /^tested=(\w+)$/m.exec(readFileSync(out, 'utf8'))?.[1];
  }

  it('yes, when a run tested all of it and passed', () => {
    expect(answer(['M1', 'M2'], [{ commit: 'M2' }])).toBe('true');
  });

  it.each<[string, Past[]]>([
    ['nothing tested this code', []],
    ...['scope', 'checks', 'vitest', 'e2e', 'build'].flatMap((job) =>
      ['failure', 'cancelled', 'skipped', 'going'].map((end): [string, Past[]] => [
        `${job} ended in "${end}"`,
        [{ commit: 'M2', jobs: { [job]: end } }],
      ]),
    ),
    ['another workflow used the name', [{ commit: 'M2', path: '.github/workflows/x.yml' }]],
    ['the record expired', [{ commit: 'M2', expired: true }]],
    ['the run came from a fork', [{ commit: 'M2', fork: true }]],
  ])('no, when %s', (_why, past) => {
    expect(answer(['M1', 'M2'], past)).toBe('false');
  });

  it('yes, while an advisory job of that run still goes, since a PR merges without it', () => {
    expect(answer(['M1', 'M2'], [{ commit: 'M2', jobs: { 'page-pictures': 'going' } }])).toBe('true');
    expect([...NEEDED_JOBS].sort()).toEqual(
      jobText(CI, 'deploy').match(/^ {4}needs: \[(.*)\]$/m)?.[1].split(', ').sort(),
    );
  });

  describe('a run with two attempts', () => {
    // Attempt 1 recorded `full`. The jobs GitHub lists are the latest attempt's.
    const recordAt = '2026-12-30T07:15:38Z';

    it('does not pair the first record with a second run of every job, which may have tested less', () => {
      expect(answer(['M1', 'M2'], [{ commit: 'M2', recordAt, scopeAt: '2026-12-30T09:00:00Z' }])).toBe('false');
    });

    it('counts when only the failed jobs ran again, since scope and its record are carried over', () => {
      expect(answer(['M1', 'M2'], [{ commit: 'M2', recordAt, scopeAt: '2026-12-30T07:15:30Z' }])).toBe('true');
    });

    it('does not count when either time is missing', () => {
      expect(answer(['M1', 'M2'], [{ commit: 'M2', recordAt: null }])).toBe('false');
      expect(answer(['M1', 'M2'], [{ commit: 'M2', scopeAt: null }])).toBe('false');
    });
  });

  describe('a run that tested only part of the code', () => {
    // A and B each passed alone, so nothing tested M2, which holds both. Docs PR C starts no browser.
    const main = ['M1', 'M2', 'C'];
    const docs: Past = { commit: 'C', on: 'M2' };

    it.each<[string, Past[]]>([
      ['the merge of C cancelled the run of M2', [{ commit: 'M1' }, { commit: 'M2', jobs: { e2e: 'cancelled' } }, docs]],
      ['the run of M2 was red', [{ commit: 'M1' }, { commit: 'M2', jobs: { e2e: 'failure' } }, docs]],
      ['the run of M2 was still going', [{ commit: 'M1' }, { commit: 'M2', jobs: { e2e: 'going' } }, docs]],
      ['M2 has no record', [{ commit: 'M1' }, docs]],
      ['the record of M2 expired', [{ commit: 'M2', expired: true }, docs]],
      ['it stood on another base', [{ commit: 'M1' }, { commit: 'M2' }, { commit: 'C', on: 'M1' }]],
      ['the chain never reaches a full run', [{ commit: 'M2', on: 'M1' }, docs]],
    ])('does not count when %s', (_why, past) => {
      expect(answer(main, past)).toBe('false');
    });

    it('counts on a base that passed in full, itself or through its own base', () => {
      expect(answer(main, [{ commit: 'M2' }, docs])).toBe('true');
      expect(answer(main, [{ commit: 'M1' }, { commit: 'M2', on: 'M1' }, docs])).toBe('true');
    });

    it('is named after its base, and is no record without one', () => {
      const name = (e2eMode: string, vitestMode: string, base = 'b') => recordName({ tree: 't', base, e2eMode, vitestMode });
      expect(name('full', 'full')).toBe('tested-tree-t-full');
      for (const [e2e, vitest] of [['skip', 'full'], ['scoped', 'scoped'], ['full', 'scoped'], ['', '']]) {
        expect(name(e2e, vitest)).toBe('tested-tree-t-on-b');
        expect(name(e2e, vitest, '')).toBe('');
      }
    });
  });

  it('answers tested=false when GitHub cannot be reached', () => {
    expect(answer(['M1'], 'unreachable')).toBe('false');
  });

  it('never answers tested=true on a pull request or merge group, where a skipped required check would pass', () => {
    for (const event of ['pull_request', 'merge_group', 'workflow_dispatch']) {
      expect(answer(['M1'], [{ commit: 'M1' }], event)).toBe('false');
    }
  });

  it('asks on a push only: a pull request would answer with its own copy of the script', () => {
    const steps: Step[] = workflowJobSteps(CI, 'scope');
    const asks = steps.filter((s) => /ciTestedTree\.mjs(?! --record)/.test(s.run));
    expect(asks.map((s) => s.if)).toEqual(["github.event_name == 'push'"]);
  });

  it('takes no answer as "run everything", wherever ci.yml reads it', () => {
    // `jobResults` below runs the job conditions on an empty answer. These are the steps' own reads.
    const reads = CI.split('\n').filter((line) => line.includes('steps.tested.outputs.tested')).map((line) => line.trim());
    expect(reads).toEqual([
      'tested: ${{ steps.tested.outputs.tested }}',
      "vitest_mode: ${{ steps.tested.outputs.tested == 'true' && 'skip' || steps.vitest-scope.outputs.mode }}",
      '--tested "${{ steps.tested.outputs.tested }}"',
      "if: steps.tested.outputs.tested != 'true'",
    ]);
    for (const event of ['push', 'workflow_dispatch', 'pull_request', 'merge_group']) {
      expect(scopeOutput('ciE2eScope.mjs', ['--event', event, '--base-ref', '', '--tested', ''])).toBe('mode=full');
    }
  });

  it('writes the record from the modes the run really used, against the base it was scoped by', () => {
    const steps: Step[] = workflowJobSteps(CI, 'scope');
    const at = (name: string) => steps.findIndex((s) => s.name === name);
    expect(steps[at('Name the record of what this run tests')].run).toContain('ciTestedTree.mjs --record');
    expect(at('Name the record of what this run tests')).toBeGreaterThan(at('Detect vitest scope'));
    const scope = jobText(CI, 'scope');
    expect(scope).toContain('E2E_MODE: ${{ steps.e2e-scope.outputs.mode }}');
    expect(scope).toContain('VITEST_MODE: ${{ steps.vitest-scope.outputs.mode }}');
    const prBase = "${{ github.event_name == 'pull_request' && format('origin/{0}', github.base_ref) || '' }}";
    const prOrMergeBase =
      "${{ github.event_name == 'pull_request' && format('origin/{0}', github.base_ref) || (github.event_name == 'merge_group' && github.event.merge_group.base_sha || '') }}";
    expect(scope).toContain(`BASE_REF: ${prBase}`); // Vitest stays full on merge_group
    expect(scope).toContain(`BASE_REF: ${prOrMergeBase}`); // record captures merge_group base for docs-only skips
    expect(scope).toContain(`--base-ref "${prOrMergeBase}"`); // e2e scope sees merge_group base_sha
  });

  it('covers the session worker in a full run, as the scoped runner does', () => {
    const full: string = workflowJobSteps(CI, 'vitest').find((s: Step) => s.name === 'Run tests (full)').run;
    const at = ['npm ci --prefix workers/labs-session-bff', 'npm run test:session-bff', 'npm run typecheck:session-bff'].map((c) => full.indexOf(c));
    expect(at[0]).toBeGreaterThan(0);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });

  it('runs all of Vitest on a push, whatever changed', () => {
    const script: string = workflowJobSteps(CI, 'scope').find((s: Step) => s.name === 'Detect vitest scope').run;
    const out = path.join(mkdtempSync(path.join(tmpdir(), 'ci-cost-')), 'output');
    execFileSync('bash', ['-e', '-c', script], { cwd: ROOT, env: { ...process.env, BASE_REF: '', GITHUB_OUTPUT: out } });
    expect(readFileSync(out, 'utf8')).toBe('mode=full\n');
  });
});

/**
 * Which jobs of ci.yml run, worked out from the file: each job's own `if` and `needs`, under GitHub's
 * rules, and the real shell of the two roll-up jobs. A wrong condition here either deploys code
 * nothing tested, or stops the deploy without a word (#120, #121).
 */
type Result = 'success' | 'failure' | 'cancelled' | 'skipped';
type Run = { event: string; tested?: boolean | ''; mode?: string; broken?: Record<string, Result> };

const JOBS = [...CI.split(/^jobs:$/m)[1].matchAll(/^ {2}([\w-]+):$/gm)].map((m) => m[1]);
/** Branch protection on `main`, read with `gh api` on 2026-12-30. */
const REQUIRED = ['checks', 'build', 'vitest', 'e2e', 'e2e-prod-build'];

/** `jobResults` makes these values up, so check that `scope` really passes on what its steps found. */
it.each([
  'e2e_mode: ${{ steps.e2e-scope.outputs.mode }}',
  'tested: ${{ steps.tested.outputs.tested }}',
  "vitest_mode: ${{ steps.tested.outputs.tested == 'true' && 'skip' || steps.vitest-scope.outputs.mode }}",
])('scope hands on %s', (binding) => {
  expect(jobText(CI, 'scope')).toContain(`\n      ${binding}\n`);
});

/** Only a push asks whether its code was tested, so on any other event the answer is empty. */
function jobResults({ event, tested = event === 'push' ? false : '', mode = 'full', broken = {} }: Run): Record<string, Result> {
  const outputs: Record<string, string> = {
    tested: String(tested),
    e2e_mode: tested ? 'skip' : mode,
    vitest_mode: tested ? 'skip' : 'full',
  };
  const results: Record<string, Result> = {};
  const needsOf = (job: string) =>
    jobText(CI, job).match(/^ {4}needs: \[?([^\]\n]*)\]?$/m)?.[1].split(', ') ?? [];
  /** Implicit `success()` looks at every job above, not only at `needs`. */
  const above = (job: string): string[] => needsOf(job).flatMap((n) => [n, ...above(n)]);
  const read = (name: string, field: string, job: string) => {
    if (!needsOf(job).includes(name)) throw new Error(`${job} reads ${name} without needing it`);
    return field === 'result' ? results[name] : outputs[field.replace('outputs.', '')];
  };

  for (const job of JOBS) {
    const text = jobText(CI, job);
    const inline = text.match(/^ {4}if: (?!>-$)(.*)$/m)?.[1];
    const block = text.match(/^ {4}if: >-\n((?: {6}.*\n)+)/m)?.[1];
    const condition = (inline ?? block ?? 'success()').replace(/\s+/g, ' ').trim();
    const js = condition
      .replace(/needs\.\*\.result/g, 'all')
      .replace(/needs\.([\w-]+)\.(result|outputs\.\w+)/g, "read('$1', '$2')")
      .replace(/^"(.*)"$/, '$1')
      .replace('github.event.pull_request.head.repo.full_name == github.repository', 'true')
      .replace(/github\.event_name/g, 'event')
      .replace(/github\.ref/g, 'ref');
    const ok = above(job).every((n) => results[n] === 'success');
    const ref =
      event === 'pull_request'
        ? 'refs/pull/9/merge'
        : event === 'merge_group'
          ? 'refs/heads/gh-readonly-queue/main/pr-9-abc1234'
          : 'refs/heads/main';
    const holds = new Function('all', 'read', 'event', 'ref', 'always', 'cancelled', 'success', 'contains', `return ${js}`)(
      needsOf(job).map((n) => results[n]),
      (name: string, field: string) => read(name, field, job),
      event,
      ref,
      () => true,
      () => false,
      () => ok,
      (list: string[], value: string) => list.includes(value),
    ) as boolean;
    const statusCheck = /\b(always|cancelled|success|failure)\(\)/.test(condition);
    if (!holds || (!statusCheck && !ok)) {
      results[job] = 'skipped';
      continue;
    }
    results[job] = broken[job] ?? 'success';
    const verdict: Step | undefined = workflowJobSteps(CI, job).find((s: Step) => s.name === 'Every e2e leg passed');
    if (verdict) {
      const shell = verdict.run.replace(/\$\{\{ needs\.([\w-]+)\.([\w.]+) \}\}/g, (_, n, field) => read(n, field, job));
      expect(shell).not.toContain('${{');
      try {
        execFileSync('bash', ['-e', '-c', shell], { stdio: 'ignore' });
      } catch {
        results[job] = 'failure';
      }
    }
  }
  return results;
}

describe('which jobs of ci.yml run', () => {
  const ran = (run: Run) => JOBS.filter((job) => jobResults(run)[job] !== 'skipped');
  const TESTS = ['checks', 'react-hooks-ratchet', 'vitest', 'e2e-legs', 'e2e'];
  /** Red here shows on the pull request, but blocks nothing. */
  const ADVISORY = ['react-hooks-ratchet', 'page-pictures'];

  it.each<[string, Run, string[]]>([
    ['a pull request', { event: 'pull_request' }, ['scope', ...TESTS, 'e2e-prod-build', 'page-pictures', 'build']],
    [
      'a pull request no page loads anything from',
      { event: 'pull_request', mode: 'skip' },
      ['scope', 'checks', 'react-hooks-ratchet', 'vitest', 'e2e', 'e2e-prod-build', 'build'],
    ],
    ['a merge queue check', { event: 'merge_group' }, ['scope', ...TESTS, 'e2e-prod-build', 'build']],
    [
      'a merge queue check no page loads anything from',
      { event: 'merge_group', mode: 'skip' },
      ['scope', 'checks', 'react-hooks-ratchet', 'vitest', 'e2e', 'e2e-prod-build', 'build'],
    ],
    ['a push of new code', { event: 'push' }, ['scope', ...TESTS, 'build', 'deploy']],
    ['a push of code already tested in full', { event: 'push', tested: true }, ['scope', 'build', 'deploy']],
    ['a run started by hand', { event: 'workflow_dispatch' }, ['scope', ...TESTS, 'build', 'deploy']],
  ])('%s', (_what, run, expected) => {
    expect(ran(run)).toEqual(expected);
    expect(Object.values(jobResults(run))).not.toContain('failure');
  });

  it.each<Result>(['failure', 'cancelled'])('no job may end in %s and still deploy or merge', (bad) => {
    const working = JOBS.filter((job) => !['e2e', 'e2e-prod-build', 'deploy', ...ADVISORY].includes(job));
    expect(working).toEqual(['scope', 'checks', 'vitest', 'e2e-legs', 'build']);
    for (const job of working) {
      const broken = { [job]: bad };
      for (const event of ['pull_request', 'merge_group'] as const) {
        for (const mode of ['full', 'skip']) {
          const checkRun = jobResults({ event, mode, broken });
          const legsNeverRan = job === 'e2e-legs' && mode === 'skip';
          // GitHub lets a skipped required check pass, so one of them has to be red.
          expect(REQUIRED.some((check) => ['failure', 'cancelled'].includes(checkRun[check])), `${job} on ${event}`).toBe(
            !legsNeverRan,
          );
        }
      }
      expect(jobResults({ event: 'push', broken }).deploy, `${job} on a push`).toBe('skipped');
      expect(jobResults({ event: 'workflow_dispatch', broken }).deploy, `${job} by hand`).toBe('skipped');
    }
    for (const job of ['scope', 'build']) {
      expect(jobResults({ event: 'push', tested: true, broken: { [job]: bad } }).deploy).toBe('skipped');
    }
  });

  it.each(['e2e', 'e2e-prod-build'])('%s is red when the browser tests broke, or never ran but should have', (check) => {
    for (const event of ['pull_request', 'merge_group'] as const) {
      for (const mode of ['full', 'scoped']) {
        const verdict = (broken: Run['broken']) => jobResults({ event, mode, broken })[check];
        for (const bad of ['failure', 'cancelled', 'skipped'] as const) {
          expect(verdict({ 'e2e-legs': bad }), `${event} ${mode}, legs ${bad}`).toBe('failure');
          expect(verdict({ scope: bad }), `${event} ${mode}, scope ${bad}`).toBe('failure');
        }
        expect(verdict({})).toBe('success');
      }
    }
  });

  it('a red advisory job stops neither the merge nor the deploy', () => {
    for (const job of ADVISORY) {
      const broken: Run['broken'] = { [job]: 'failure' };
      for (const event of ['pull_request', 'merge_group'] as const) {
        const checkRun = jobResults({ event, broken });
        expect(REQUIRED.map((check) => checkRun[check])).toEqual(REQUIRED.map(() => 'success'));
      }
      expect(jobResults({ event: 'push', broken }).deploy).toBe('success');
    }
  });

  it.each(['checks', 'vitest', 'e2e', 'build'])('new code does not deploy when %s was skipped for any reason', (job) => {
    expect(jobResults({ event: 'push', broken: { [job]: 'skipped' } }).deploy).toBe('skipped');
  });

  it('scans the commit itself on every push, even one whose files were tested', () => {
    const steps: Step[] = workflowJobSteps(CI, 'scope');
    expect(steps.find((s) => s.run === 'npm run check:opsec')?.if).toBe('');
  });
});

/**
 * On a pull request these scripts are the pull request's own copies. They cannot stop `vitest`, whose
 * scope is worked out in ci.yml itself, so a broken one fails here.
 */
describe('what the scope job picks for a real diff', () => {
  function branch(...changed: string[]) {
    const dir = mkdtempSync(path.join(tmpdir(), 'ci-scope-'));
    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: dir, stdio: 'ignore' });
    git('init', '-q', '-b', 'main');
    git('commit', '-q', '--allow-empty', '-m', 'base');
    git('checkout', '-q', '-b', 'pr');
    for (const file of changed) {
      mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      writeFileSync(path.join(dir, file), 'x');
    }
    git('add', '.');
    git('commit', '-q', '-m', 'change');
    return dir;
  }

  it.each([
    [['src/shared/a.ts'], 'full', ['smoke-1', 'smoke-2', 'visual'], 'full'],
    [['src/drums/a.ts'], 'scoped', ['smoke-1', 'visual'], 'scoped'],
    [['src/drums/e2e/a.spec.ts'], 'scoped', ['smoke-1', 'visual', 'repeat'], 'scoped'],
    [['docs/a.md'], 'skip', [], 'full'],
    // The scoped Vitest runner lives in scripts/, so a change there must not be tested by it.
    [['scripts/a.mjs', 'src/drums/a.ts'], 'full', ['smoke-1', 'smoke-2', 'visual'], 'full'],
  ])('%j', (changed, mode, legs, vitest) => {
    const cwd = branch(...changed);
    expect(scopeOutput('ciE2eScope.mjs', ['--event', 'pull_request', '--base-ref', 'main', '--tested', ''], cwd)).toBe(`mode=${mode}`);
    expect(scopeOutput('ciE2eLegs.mjs', ['main', mode], cwd)).toBe(`legs=${JSON.stringify(legs)}`);
    const script: string = workflowJobSteps(CI, 'scope').find((s: Step) => s.name === 'Detect vitest scope').run;
    const out = path.join(cwd, 'output');
    execFileSync('bash', ['-e', '-c', script], { cwd, env: { ...process.env, BASE_REF: 'main', GITHUB_OUTPUT: out } });
    expect(readFileSync(out, 'utf8')).toBe(`mode=${vitest}\n`);
  });

  it('on merge_group runs full e2e for browser changes and skips only non-browser diffs', () => {
    const appDir = branch('src/drums/a.ts');
    expect(scopeOutput('ciE2eScope.mjs', ['--event', 'merge_group', '--base-ref', 'main', '--tested', 'true'], appDir)).toBe(
      'mode=full',
    );
    const docsDir = branch('docs/a.md');
    expect(scopeOutput('ciE2eScope.mjs', ['--event', 'merge_group', '--base-ref', 'main', '--tested', ''], docsDir)).toBe(
      'mode=skip',
    );
    expect(resolveCiE2eScope({ event: 'merge_group', tested: true, changedFiles: [] }).mode).toBe('full');
  });

  // Git shows a move as its new path alone, so this read as a change to one app.
  it('counts a file moved out of a shared folder as a shared change', () => {
    const cwd = branch('src/shared/beat/a.ts');
    mkdirSync(path.join(cwd, 'src/drums'));
    execFileSync('git', ['mv', 'src/shared/beat/a.ts', 'src/drums/a.ts'], { cwd });
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'move'], { cwd });
    expect(scopeOutput('ciE2eScope.mjs', ['--event', 'pull_request', '--base-ref', 'HEAD~1'], cwd)).toBe('mode=full');
    const step = (name: string) => {
      const out = path.join(cwd, 'output');
      writeFileSync(out, '');
      const script = workflowJobSteps(CI, 'scope')
        .find((s: Step) => s.name === name)
        .run.replace('${{ github.event_name }}', 'pull_request')
        .replace('origin/${{ github.base_ref }}', 'HEAD~1');
      execFileSync('bash', ['-e', '-c', script], { cwd, env: { ...process.env, BASE_REF: 'HEAD~1', GITHUB_OUTPUT: out }, stdio: 'ignore' });
      return readFileSync(out, 'utf8').trim();
    };
    expect(step('Detect vitest scope')).toBe('mode=full');
    expect(step('Check for shared tempo analysis file changes')).toBe('beat_changed=true');
  });

  it('no other script or workflow hides where a moved file came from', () => {
    // These choose no test: they read names for private terms, ask about one file, or look only at files that still exist.
    const exempt = ['check-opsec.mjs', 'agent-hooks/session-start.mjs', 'check-react-hooks-ratchet.mjs', 'check-knip-exports-ratchet.mjs'];
    const files = ['scripts', '.github', '.husky'].flatMap((dir) =>
      readdirSync(path.join(ROOT, dir), { recursive: true, withFileTypes: true })
        .filter((e) => e.isFile())
        .map((e) => path.relative(ROOT, path.join(e.parentPath, e.name))),
    );
    const diffs = files
      .filter((f) => !exempt.includes(f.replace('scripts/', '')))
      .flatMap((f) => readFileSync(path.join(ROOT, f), 'utf8').split('\n').map((line) => `${f}: ${line.trim()}`))
      .filter((line) => /\bdiff\b.*--name-only/.test(line));
    expect(diffs.length).toBeGreaterThan(10);
    expect(diffs.filter((line) => !line.includes('--no-renames'))).toEqual([]);
  });
});

describe('the browser tests in ci.yml', () => {
  it('serves both smoke legs a production build, made in the leg', () => {
    // Without the variable Playwright starts the dev server, and the leg passes on the wrong build.
    const legs = jobText(CI, 'e2e-legs');
    expect(legs).toContain("LABS_E2E_PREVIEW: ${{ startsWith(matrix.leg, 'smoke-') && '1' || '' }}");
    const steps: Step[] = workflowJobSteps(CI, 'e2e-legs');
    const at = (run: string) => steps.findIndex((s) => s.run.includes(run));
    const build = steps[at('npx vite build')];
    expect(build.if).toBe("startsWith(matrix.leg, 'smoke-')");
    expect(steps[at('--expect-e2e-hooks')].if).toBe(build.if);
    expect(at('npx vite build')).toBeLessThan(at('test:e2e:smoke'));
    expect(legs).toMatch(/NODE_ENV: production\n\s+VITE_APP_ENV: production\n\s+VITE_LABS_E2E_HOOKS: '1'/);
  });

  it.each([['path: out/', 0], ['path: dist/', 1], ['path: dist  # a comment', 1]])('a leg that uploads "%s" exits %i', (upload, status) => {
    const cwd = mkdtempSync(path.join(tmpdir(), 'ci-dist-'));
    mkdirSync(path.join(cwd, '.github/workflows'), { recursive: true });
    const build = '  build:\n    steps:\n    - run: npm run build\n      env:\n        NODE_ENV: production\n';
    writeFileSync(path.join(cwd, '.github/workflows/ci.yml'), `jobs:\n${build}  e2e-legs:\n    steps:\n    - with:\n        ${upload}\n`);
    expect(spawnSync('node', [path.join(ROOT, 'scripts/check-prod-build-mode.mjs')], { cwd }).status).toBe(status);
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

    it.each(['push', 'workflow_dispatch'])('a %s to main is never scoped: everything, or nothing on tested code', (event) => {
      for (const changedFiles of [['src/drums/App.tsx'], ['docs/a.md'], []]) {
        expect(resolveCiE2eScope({ event, changedFiles }).mode).toBe('full');
        expect(resolveCiE2eScope({ event, changedFiles, tested: true }).mode).toBe('skip');
      }
    });
  });

  describe('runner-waste guards on companion workflows', () => {
    const CODEQL = readFileSync(path.join(WORKFLOWS, 'codeql.yml'), 'utf8');
    const LIVE_SITE = readFileSync(path.join(WORKFLOWS, 'live-site.yml'), 'utf8');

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

describe('the nightly report', () => {
  /** Runs the report's own script against a fake GitHub that has the issue open or not. */
  async function report(result: string, issueOpen: boolean) {
    const done: string[] = [];
    const say = (what: string) => async () => void done.push(what);
    const issues = {
      listForRepo: async () => ({ data: issueOpen ? [{ number: 1, title: 'Nightly Portfolio Audit is failing' }] : [] }),
      create: say('open'),
      createComment: say('comment'),
      update: say('close'),
    };
    const needs = JSON.stringify({ needed: { result: 'success' }, 'playwright-cold': { result } });
    const script = jobText(NIGHTLY, 'notify').split('script: |\n')[1].replace('${{ toJSON(needs) }}', needs);
    const context = { repo: {}, runId: 1, serverUrl: '' };
    const run = new Function('github', 'context', 'process', `return (async () => {${script}})()`);
    await run({ rest: { issues } }, context, { env: { RESULTS: '' } });
    return done;
  }

  // A job that runs out of time ends `cancelled` (run 32234681576), and the report said "green again".
  it.each(['failure', 'cancelled'])('says so when a job ends %s', async (result) => {
    expect(await report(result, false)).toEqual(['open']);
    expect(await report(result, true)).toEqual(['comment']);
  });

  it('closes the issue on a green night', async () => {
    expect(await report('success', true)).toEqual(['comment', 'close']);
    expect(await report('success', false)).toEqual([]);
  });
});

it('the live-site check runs out of time before its job does, so that it fails and files an issue', () => {
  const job = jobText(readFileSync(path.join(WORKFLOWS, 'live-site.yml'), 'utf8'), 'live-site');
  const [jobLimit, stepLimit] = [/^ {4}timeout-minutes: (\d+)$/m, /^ {8}id: live\n(?: {8}#.*\n)* {8}timeout-minutes: (\d+)$/m].map((re) => Number(job.match(re)?.[1]));
  expect(stepLimit).toBeLessThan(jobLimit);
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
