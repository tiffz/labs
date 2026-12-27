#!/usr/bin/env node
/**
 * Make this checkout run its own git hooks, not another checkout's.
 *
 * The Claude desktop app sets `core.hooksPath` in every worktree it makes to the MAIN checkout's
 * `.husky/_`. That checkout can be months old: from October to December 2026 the commits of 19
 * worktrees ran October's pre-commit hook, which had no gate lock, so several sessions type-checked
 * and linted at once and the laptop reached load 170 (root cause class `gate-overload`).
 *
 * Without that line git falls back to `.husky/_`, which husky sets for the whole clone and which
 * each checkout has its own copy of. Runs after `npm ci` (`prepare`) and at the start of presubmit,
 * for worktrees that already exist.
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import process from 'node:process';

/** Undefined when git has no answer. */
const git = (...args) => {
  try {
    return execFileSync('git', args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return undefined;
  }
};

const foreign = git('config', '--worktree', '--get', 'core.hooksPath');
const shared = git('config', '--local', '--get', 'core.hooksPath');
// In a clone without per-worktree settings `--worktree` means `--local`: nothing to choose between.
const separate = git('config', '--get', 'extensions.worktreeConfig') === 'true';

if (
  !process.env.CI &&
  separate &&
  foreign &&
  foreign !== '.husky/_' &&
  shared === '.husky/_' &&
  existsSync('.husky/_/pre-commit')
) {
  git('config', '--worktree', '--unset', 'core.hooksPath');
  console.log(`Git hooks: now this checkout's own. They were ${foreign}.`);
}
