import { execSync } from 'node:child_process';

/**
 * Shared diff discovery for presubmit scoping (`diff-change-class.mjs`,
 * `run-changed-app-tests.mjs`, `run-scoped-e2e.mjs`).
 *
 * In CI, compare only committed refs (`baseRef...HEAD`). Locally, `npm run presubmit`
 * runs *before* `git commit`, so union committed changes with staged, unstaged, and
 * untracked files — otherwise a fresh branch before its first commit sees 0 files and
 * silently falls back to the full 10-minute cross-app suite.
 */
export function resolveBaseRef(base) {
  if (base) return base;
  try {
    execSync('git rev-parse --verify origin/main', { stdio: 'ignore' });
    return 'origin/main';
  } catch {
    return 'HEAD~1';
  }
}

function linesOf(cmd, cwd) {
  return execSync(cmd, { cwd, encoding: 'utf8' })
    .split('\n')
    .filter(Boolean);
}

export function listChangedFiles(baseRef, { cwd = process.cwd(), ci = Boolean(process.env.CI) } = {}) {
  const files = new Set();
  try {
    for (const f of linesOf(`git diff --name-only ${baseRef}...HEAD`, cwd)) files.add(f);
  } catch {
    for (const f of linesOf(`git diff --name-only ${baseRef} HEAD`, cwd)) files.add(f);
  }
  if (!ci) {
    try {
      for (const f of linesOf('git diff --name-only HEAD', cwd)) files.add(f);
      for (const f of linesOf('git ls-files --others --exclude-standard', cwd)) files.add(f);
    } catch {
      // Non-git or shallow edge case: committed diff above is the best available signal.
    }
  }
  return [...files].sort();
}

/** True when a diff touches cross-cutting runtime/e2e code that warrants full browser smoke. */
export function needsFullE2eSmoke(files) {
  const fullPatterns = [
    /^src\/shared\//,
    /^e2e\//,
    /^vite\.config/,
    /^playwright\.config/,
    /^package/,
    /^\.github\/workflows\//,
  ];
  return files.some((f) => {
    // Vitest unit/guardrail tests under src/shared/ are never bundled into browser apps.
    if (/^src\/shared\/.*\.test\.tsx?$/.test(f)) return false;
    return fullPatterns.some((re) => re.test(f));
  });
}
