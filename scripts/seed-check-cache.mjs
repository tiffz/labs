#!/usr/bin/env node
/**
 * Give a new worktree the lint and type-check results another worktree already has.
 *
 *   node scripts/seed-check-cache.mjs eslint/lint
 *
 * ESLint files its results under absolute paths, so a new worktree found none and spent 3-7 minutes
 * linting files another worktree had just passed. This copies the newest cache and swaps the path.
 *
 * It cannot hide a failure: ESLint and tsc still compare every file's content (and ESLint its
 * config) with the cache, and redo what differs. Two lint plugins put no version in that config, so
 * it only copies between checkouts whose lockfiles agree on every ESLint and TypeScript package.
 * No cache to copy, or any error, means a normal full run.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** Versions of the packages that decide lint and type results. */
function toolVersions(dir) {
  const { packages } = JSON.parse(readFileSync(path.join(dir, 'package-lock.json'), 'utf8'));
  return Object.entries(packages)
    .filter(([name]) => /eslint|typescript/.test(name))
    .map(([name, { version }]) => `${name}@${version}`)
    .sort()
    .join();
}

function newestSource(root, cache) {
  const tools = toolVersions(root);
  return execFileSync('git', ['worktree', 'list', '--porcelain'], { cwd: root, encoding: 'utf8' })
    .split('\n')
    .filter((line) => line.startsWith('worktree '))
    .map((line) => line.slice('worktree '.length))
    .filter((dir) => dir !== root && existsSync(path.join(dir, '.cache', cache)))
    .filter((dir) => existsSync(path.join(dir, 'package-lock.json')) && toolVersions(dir) === tools)
    .map((dir) => ({ dir, at: statSync(path.join(dir, '.cache', cache)).mtimeMs }))
    .sort((a, b) => b.at - a.at)[0]?.dir;
}

function seed(cache) {
  const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
  const target = path.join(root, '.cache', cache);
  if (existsSync(target)) return;
  const source = newestSource(root, cache);
  if (!source) return;

  // Match from the opening quote to the slash, so /x/app never rewrites /x/app-two.
  const prefix = (dir) => JSON.stringify(`${dir}/`).slice(0, -1);
  const text = readFileSync(path.join(source, '.cache', cache), 'utf8').replaceAll(prefix(source), () => prefix(root));
  JSON.parse(text); // Another checkout may be writing it right now; never keep half a file.

  mkdirSync(path.dirname(target), { recursive: true });
  const partial = `${target}.${process.pid}.tmp`;
  writeFileSync(partial, text);
  renameSync(partial, target);
  console.log(`seed-check-cache: ${cache} copied from ${path.basename(source)}`);
}

const cache = process.argv[2];
if (!cache) {
  console.error('usage: seed-check-cache.mjs <path under .cache>');
  process.exit(1);
}
try {
  seed(cache);
} catch (error) {
  console.warn(`seed-check-cache: ${cache} not copied (${error.message}); running in full`);
}
