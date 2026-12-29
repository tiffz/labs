/**
 * Git sets `GIT_DIR` and friends while a hook runs, and the pre-commit and pre-push hooks run these
 * tests. Inherited, they point every `git` a test starts at the real repo, whatever its `cwd`: on
 * 2026-12-28 and 12-29, `git init` in a throwaway folder set `core.bare` in the shared `.git/config`
 * and broke git in every worktree, and `git config user.name Test` renamed the author for all of them.
 *
 * Four test files each stripped these by hand and two forgot, so every test file now starts without
 * them.
 */
for (const name of Object.keys(process.env)) {
  if (name.startsWith('GIT_')) delete process.env[name];
}

export {};
