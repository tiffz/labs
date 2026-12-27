// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';

/** `scripts/seed-check-cache.mjs`: a new worktree starts from another worktree's lint results. */

const SCRIPT = resolve(__dirname, '../../scripts/seed-check-cache.mjs');
const CACHE = 'eslint/lint';
let base: string;
let main: string;
let fresh: string;

const cacheOf = (dir: string) => join(dir, '.cache', CACHE);
const lockfile = (versions: Record<string, string>) =>
  JSON.stringify({
    packages: Object.fromEntries(Object.entries(versions).map(([name, version]) => [`node_modules/${name}`, { version }])),
  });

function writeCache(dir: string, text = JSON.stringify([{ [`${dir}/src/a.ts`]: '1', [`${dir}-two/src/a.ts`]: '2' }])) {
  mkdirSync(dirname(cacheOf(dir)), { recursive: true });
  writeFileSync(cacheOf(dir), text);
}

// Git's own variables would point these commands at the real repo when a hook runs this test.
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))) as NodeJS.ProcessEnv;
const git = (...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: main, env, stdio: 'pipe' });
const seed = () => execFileSync(process.execPath, [SCRIPT, CACHE], { cwd: fresh, env, stdio: 'pipe' });

beforeEach(() => {
  // A space and brackets, like the owner's checkout.
  base = realpathSync(mkdtempSync(join(tmpdir(), 'seed cache [x] ')));
  main = join(base, 'app');
  fresh = join(base, 'fresh');
  mkdirSync(main);
  git('init', '-q');
  writeFileSync(join(main, 'package-lock.json'), lockfile({ eslint: '9.0.0', react: '19.0.0' }));
  git('add', '.');
  git('commit', '-qm', 'init');
  git('worktree', 'add', '-q', fresh);
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

it('copies the cache and points it at the new worktree, leaving look-alike paths alone', () => {
  writeCache(main);
  seed();
  expect(JSON.parse(readFileSync(cacheOf(fresh), 'utf8'))).toEqual([
    { [`${fresh}/src/a.ts`]: '1', [`${main}-two/src/a.ts`]: '2' },
  ]);
});

it('takes the newest cache', () => {
  const other = join(base, 'other');
  git('worktree', 'add', '-q', other);
  writeCache(main);
  writeCache(other, JSON.stringify([{ [`${other}/src/new.ts`]: '1' }]));
  utimesSync(cacheOf(main), new Date(0), new Date(0));
  seed();
  expect(readFileSync(cacheOf(fresh), 'utf8')).toContain('new.ts');
});

it('keeps a cache the worktree already has', () => {
  writeCache(main);
  writeCache(fresh, '["mine"]');
  seed();
  expect(readFileSync(cacheOf(fresh), 'utf8')).toBe('["mine"]');
});

it('ignores a checkout on another ESLint version, but not one with another React', () => {
  writeCache(main);
  writeFileSync(join(fresh, 'package-lock.json'), lockfile({ eslint: '9.1.0', react: '19.0.0' }));
  seed();
  expect(existsSync(cacheOf(fresh))).toBe(false);
  writeFileSync(join(fresh, 'package-lock.json'), lockfile({ eslint: '9.0.0', react: '19.1.0' }));
  seed();
  expect(existsSync(cacheOf(fresh))).toBe(true);
});

it('drops a half-written cache and lets the check run in full', () => {
  writeCache(main, '[{"half');
  seed();
  expect(existsSync(cacheOf(fresh))).toBe(false);
});
