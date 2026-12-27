/**
 * Every worktree the Claude app makes points at the main checkout's git hooks, however old those are.
 * `scripts/use-own-hooks.mjs` puts that right. Tried here with a real clone and a real worktree.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = resolve('scripts/use-own-hooks.mjs');
let root: string;
let main: string;
let worktree: string;

const env = {
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => name !== 'CI' && !name.startsWith('GIT_'))),
  GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com',
};
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
const hooksIn = (checkout: string, text: string) => {
  mkdirSync(join(checkout, '.husky/_'), { recursive: true });
  writeFileSync(join(checkout, '.husky/_/pre-commit'), `#!/bin/sh\necho ${text}\n`, { mode: 0o755 });
};
const useOwn = (cwd: string) => execFileSync('node', [SCRIPT], { cwd, env, encoding: 'utf8' });
const hookThatRuns = (cwd: string) => {
  writeFileSync(join(cwd, 'file'), String(Math.random()));
  git(cwd, 'add', 'file');
  return execFileSync('sh', ['-c', 'git commit -qm x 2>&1'], { cwd, env, encoding: 'utf8' }).trim();
};

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'own-hooks-')));
  main = join(root, 'main');
  worktree = join(root, 'worktree');
  mkdirSync(main);
  git(main, 'init', '-q');
  writeFileSync(join(main, '.gitignore'), '.husky/_\n');
  git(main, 'add', '.');
  git(main, 'commit', '-qm', 'start');
  hooksIn(main, 'old hook');
  git(main, 'worktree', 'add', '-q', worktree);
  hooksIn(worktree, 'own hook');
  git(main, 'config', 'core.hooksPath', '.husky/_');
  git(main, 'config', 'extensions.worktreeConfig', 'true');
  git(worktree, 'config', '--worktree', 'core.hooksPath', join(main, '.husky/_'));
});
afterEach(() => rmSync(root, { recursive: true }));

describe('which git hooks a worktree runs', () => {
  it('runs its own after the script, and the main checkout’s before', () => {
    expect(hookThatRuns(worktree)).toBe('old hook');
    expect(useOwn(worktree)).toContain("this checkout's own");
    expect(hookThatRuns(worktree)).toBe('own hook');
  });

  it('leaves the main checkout alone, and says nothing the second time', () => {
    useOwn(worktree);
    expect(useOwn(worktree)).toBe('');
    expect(useOwn(main)).toBe('');
    expect(hookThatRuns(main)).toBe('old hook');
  });

  it('keeps the other hooks while this checkout has none, so a commit is never unchecked', () => {
    rmSync(join(worktree, '.husky'), { recursive: true });
    expect(useOwn(worktree)).toBe('');
    expect(hookThatRuns(worktree)).toBe('old hook');
  });

  it('runs where it is needed', () => {
    const { scripts } = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> };
    expect(scripts.prepare).toBe('husky && node scripts/use-own-hooks.mjs');
    expect(readFileSync('scripts/presubmit.sh', 'utf8')).toContain('node scripts/use-own-hooks.mjs');
  });

  /*
   * A worktree made with `git worktree add` has no `.husky/_` until someone runs `npm ci`, and git skips
   * a missing hook without a word. PR 428 was pushed that way, unchecked, and CI caught what the commit
   * hook would have fixed. Six of 26 worktrees were in that state. So the files git runs are committed.
   */
  it('has hooks in a fresh worktree, before anything is installed', () => {
    const tracked = execFileSync('git', ['ls-files', '-s', '.husky'], { env, encoding: 'utf8' });
    for (const hook of ['pre-commit', 'pre-push']) {
      expect(tracked).toMatch(new RegExp(`^100755 .*\\.husky/_/${hook}$`, 'm'));
      expect(tracked).toMatch(new RegExp(`^100755 .*\\.husky/${hook}$`, 'm'));
    }
    // A husky update may change its runner; this copy has to follow.
    expect(readFileSync('.husky/_/h', 'utf8')).toBe(readFileSync('node_modules/husky/husky', 'utf8'));
  });
});
