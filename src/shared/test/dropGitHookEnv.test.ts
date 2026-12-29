import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  delete process.env.GIT_DIR;
});

it('stops a hook’s GIT_DIR from reaching the git a test starts', async () => {
  const gitDir = () =>
    execFileSync(process.execPath, ['-p', 'process.env.GIT_DIR'], {
      encoding: 'utf8',
    }).trim();
  process.env.GIT_DIR = '/nowhere/.git';
  expect(gitDir()).toBe('/nowhere/.git');
  vi.resetModules();
  await import('./dropGitHookEnv');
  expect(gitDir()).toBe('undefined');
});

it('runs before every test file', () => {
  const config = readFileSync(resolve(__dirname, '../../../vite.config.ts'), 'utf8');
  expect(config).toMatch(
    /setupFiles: \[[^\]]*'\.\/shared\/test\/dropGitHookEnv\.ts'/
  );
});
