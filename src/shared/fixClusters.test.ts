import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  fixClusters,
  formatFixClusters,
  recentFixClusters,
  // @ts-expect-error -- plain .mjs script module, no types
} from '../../scripts/lib/fixClusters.mjs';

const DAY = 86_400;
const START = Date.UTC(2026, 11, 1) / 1000;
const fix = (at: number, files = ['src/a.ts'], subject = 'fix(a): x') => ({ at: START + at, subject, files });

/** `full`: three fixes on main, plus one inside a merged branch, which main counts once. `shallow`: its clone. */
function shallowRepo(dir: string): string {
  const clean = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
  const git = (cwd: string, args: string[], at = START) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
      cwd,
      stdio: 'pipe',
      env: { ...clean, GIT_COMMITTER_DATE: `${at} +0000` },
    });
  git(dir, ['init', '-q', '-b', 'main', 'full']);
  const full = join(dir, 'full');
  const commit = (day: number) => {
    writeFileSync(join(full, 'a b.ts'), String(day));
    git(full, ['add', '.']);
    git(full, ['commit', '-q', '-m', 'fix: x'], START + day * DAY);
  };
  commit(0);
  commit(7);
  git(full, ['checkout', '-q', '-b', 'side']);
  commit(8);
  git(full, ['checkout', '-q', 'main']);
  git(full, ['merge', '-q', '--no-ff', '-m', 'Merge side', 'side'], START + 9 * DAY);
  commit(14);
  git(dir, ['clone', '-q', '--depth', '1', `file://${full}`, 'shallow']);
  return full;
}

describe('fixClusters', () => {
  it('counts a third fix exactly 14 days after the first, and not one second later', () => {
    expect(fixClusters([fix(0), fix(DAY), fix(14 * DAY)])).toEqual([
      { file: 'src/a.ts', fixes: 3, from: START, to: START + 14 * DAY },
    ]);
    expect(fixClusters([fix(0), fix(DAY), fix(14 * DAY + 1)])).toEqual([]);
  });

  it('counts only commits titled as fixes', () => {
    const third = (subject: string) => fixClusters([fix(0), fix(1), fix(2, ['src/a.ts'], subject)]).length;
    expect(['fix: x', 'fix(a,b)!: x', 'Fix the x'].map(third)).toEqual([1, 1, 1]);
    expect(['feat(a): fix x', 'fixture: x', 'perf(a): x'].map(third)).toEqual([0, 0, 0]);
  });

  it('leaves out files a fix changes without them being at fault', () => {
    const files = [
      'docs/x.json',
      'src/a/README.md',
      '.cursor/rules/x.mdc',
      'package-lock.json',
      'workers/w/package-lock.json',
      'src/ui/generatedSharedCatalog.ts',
      'src/shared/componentSizeBaseline.json',
      'src/w/__snapshots__/x.test.ts.snap',
      'public/muscle/models/a.glb',
    ];
    const kept = ['src/a.test.ts', 'src/a/writeBaseline.ts'];
    const commits = [0, 1, 2].map((at) => fix(at, [...files, ...kept]));
    expect(fixClusters(commits).map((c: { file: string }) => c.file)).toEqual(kept);
  });

  it('reports a cluster only while its latest fix is recent', () => {
    const commits = [fix(0), fix(DAY), fix(2 * DAY)];
    expect(fixClusters(commits, START + 2 * DAY)).toHaveLength(1);
    expect(fixClusters(commits, START + 2 * DAY + 1)).toEqual([]);
  });
});

describe('formatFixClusters', () => {
  const clusters = (count: number) =>
    Array.from({ length: count }, (_, i) => ({ file: `f${i}.ts`, fixes: 20 - i, from: START, to: START + DAY }));

  it('lists ten files and counts the rest', () => {
    const report = formatFixClusters(clusters(12));
    expect(report).toContain('**12 file(s)**');
    expect(report.match(/^\| `f/gm)).toHaveLength(10);
    expect(report).toContain('| `f9.ts` | 11 | 2026-12-01 to 2026-12-02 |\n\nThe other 2 had 10 or fewer.');
    expect(formatFixClusters(clusters(10))).not.toContain('The other');
  });
});

describe('the weekly commands, with a GitHub that has no runs', () => {
  let dir = '';
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'fake-gh-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const run = (script: string, args: string[], cwd = '.') => {
    writeFileSync(join(dir, 'gh'), `#!/bin/sh\necho '{"total_count":0,"workflow_runs":[]}'\n`);
    chmodSync(join(dir, 'gh'), 0o755);
    const { status, stdout, stderr } = spawnSync('node', [resolve('scripts', script), ...args], {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, PATH: `${dir}${delimiter}${process.env.PATH}` },
    });
    return { status, out: stdout + stderr };
  };

  it('ci-causes gives no result for days it cannot read, instead of nothing to do', () => {
    const { status, out } = run('ci-causes.mjs', ['--days', 'abc', '--check']);
    expect(out).toContain('there is no result: Error: the start of the window must be a date');
    expect(status).toBe(2);
  });

  it('ci-health-report gives no result for a workflow that does not exist', () => {
    const { status, out } = run('ci-health-report.mjs', ['--workflow', 'nope.yml']);
    expect(out).toContain('There is no .github/workflows/nope.yml');
    expect(status).toBe(2);
  });

  it('ci-health-report exits 2 on a shallow clone', () => {
    shallowRepo(dir);
    const { status, out } = run('ci-health-report.mjs', [], join(dir, 'shallow'));
    expect(out).toContain('Not measured: this clone is shallow');
    expect(status).toBe(2);
  });
});

describe('recentFixClusters', () => {
  let dir = '';
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('reads git history back past the window, and refuses a shallow clone', () => {
    dir = mkdtempSync(join(tmpdir(), 'fix-clusters-'));
    const full = shallowRepo(dir);
    // One day of report: the first two fixes are older than it, and still count.
    const now = (START + 14 * DAY + 60) * 1000;
    expect(recentFixClusters(1, { cwd: full, now })).toEqual([
      { file: 'a b.ts', fixes: 3, from: START, to: START + 14 * DAY },
    ]);
    expect(() => recentFixClusters(1, { cwd: join(dir, 'shallow'), now })).toThrow('shallow');
  });
});
