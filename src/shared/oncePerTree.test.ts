/**
 * `scripts/once-per-tree.mjs` skips a command that already passed on the same code. Skipping one
 * that did not would let a broken commit out, so every way the code can differ is tried here, in a
 * throwaway repository.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = resolve('scripts/once-per-tree.mjs');
let repo: string;
let tally: string;

/**
 * Git sets `GIT_*` inside a hook, and they would point the throwaway repo at this one. `test:fast`
 * sets FAST_TESTS, which is one of the settings tried below.
 */
const env = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !/^(CI$|FAST_TESTS$|GIT_)/.test(name)),
);
const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, env, encoding: 'utf8' });
const write = (name: string, text: string) => writeFileSync(join(repo, name), text);

/** Runs a command that leaves a mark each time it really runs. */
function gate(then = '', over: Record<string, string> = {}) {
  const code = `require('fs').appendFileSync(${JSON.stringify(tally)}, 'x');${then}`;
  return spawnSync('node', [SCRIPT, 'node', '-e', code], { cwd: repo, env: { ...env, ...over }, encoding: 'utf8' });
}
const runs = () => (existsSync(tally) ? readFileSync(tally, 'utf8').length : 0);

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), 'once-per-tree-'));
  tally = `${repo}-tally`;
  git('init', '-q');
  write('a.txt', 'one');
  git('add', '.');
});
afterEach(() => {
  rmSync(repo, { recursive: true });
  rmSync(tally, { force: true });
});

describe('running a gate once per version of the code', () => {
  it('skips the second run, also when the code was committed in between', () => {
    expect(gate().status).toBe(0);
    git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'x');
    const again = gate();
    expect(again.status).toBe(0);
    expect(again.stdout).toContain('Not running it again');
    expect(runs()).toBe(1);
  });

  it.each([
    ['an edit nobody staged', () => write('a.txt', 'two')],
    ['a new file git does not know', () => write('b.txt', 'new')],
    ['a deleted file', () => rmSync(join(repo, 'a.txt'))],
  ])('runs again after %s', (_what, change) => {
    gate();
    change();
    gate();
    expect(runs()).toBe(2);
  });

  it('runs again after a same-length edit made in the second git indexed the file', () => {
    // Fixed times, so the case comes up on every run and not only when the clock allows it.
    const indexed = new Date('2020-01-01T00:00:00Z');
    const at = (name: string) => utimesSync(join(repo, name), indexed, indexed);
    git('config', 'core.trustctime', 'false');
    at('a.txt');
    git('add', '.');
    at('.git/index');
    gate();
    write('a.txt', 'two');
    at('a.txt');
    gate();
    expect(runs()).toBe(2);
  });

  it('runs again for another command, another test mode, and on CI', () => {
    gate();
    gate('0;');
    gate('', { FAST_TESTS: 'true' });
    gate('', { CI: 'true' });
    expect(runs()).toBe(4);
  });

  it('never remembers a failure', () => {
    expect(gate('process.exit(3)').status).toBe(3);
    expect(gate('process.exit(3)').status).toBe(3);
    expect(runs()).toBe(2);
  });

  it('does not remember a pass when a file changed during the run', () => {
    const edit = `require('fs').writeFileSync('a.txt', 'mid-run')`;
    gate(edit);
    // Back to the code the first run started from. That run never tested it whole.
    write('a.txt', 'one');
    gate(edit);
    expect(runs()).toBe(2);
  });

  it('leaves what is staged as it was', () => {
    write('b.txt', 'not staged');
    gate();
    expect(git('status', '--porcelain')).toBe('A  a.txt\n?? b.txt\n');
  });

  it('spares the push the suite that its commit just passed', () => {
    // The real two steps, with a stand-in for the suite. They once set FAST_TESTS differently, so
    // the push never recognised the commit's pass and ran everything again.
    const { scripts } = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> };
    const once = scripts['test:fast:once'].replace('scripts/once-per-tree.mjs', JSON.stringify(SCRIPT));
    expect(once).toContain(SCRIPT);
    write('suite.js', `require('fs').appendFileSync(${JSON.stringify(tally)}, 'x')`);
    write('package.json', JSON.stringify({ scripts: { 'test:fast': 'node suite.js', 'test:fast:once': once } }));
    const step = (name: string) => {
      const { status, stderr } = spawnSync('node', [resolve('scripts', name)], { cwd: repo, env, encoding: 'utf8' });
      expect(status, stderr).toBe(0);
    };
    const commit = () => git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'x');
    git('add', '.');
    commit();
    mkdirSync(join(repo, 'src/shared'), { recursive: true });
    write('src/shared/a.ts', '1');
    git('add', '.');
    step('run-staged-tests.mjs');
    expect(runs()).toBe(1);
    commit();
    step('run-changed-app-tests.mjs');
    expect(runs()).toBe(1);
    write('src/shared/a.ts', '2');
    step('run-changed-app-tests.mjs');
    expect(runs()).toBe(2);
  });
});
