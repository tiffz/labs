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

/** Both ends of a move, hence `--no-renames`: a file that left `src/shared` can break every app. */
export function listChangedFiles(baseRef, { cwd = process.cwd(), ci = Boolean(process.env.CI) } = {}) {
  const files = new Set();
  try {
    for (const f of linesOf(`git diff --no-renames --name-only ${baseRef}...HEAD`, cwd)) files.add(f);
  } catch {
    for (const f of linesOf(`git diff --no-renames --name-only ${baseRef} HEAD`, cwd)) files.add(f);
  }
  if (!ci) {
    try {
      for (const f of linesOf('git diff --no-renames --name-only HEAD', cwd)) files.add(f);
      for (const f of linesOf('git ls-files --others --exclude-standard', cwd)) files.add(f);
    } catch {
      // Non-git or shallow edge case: committed diff above is the best available signal.
    }
  }
  return [...files].sort();
}

/** Files no browser page ever loads (docs, CI failure records, agent guidance, git hooks, Vitest unit tests). */
export const NON_BROWSER_FILE_RE = /(\.md$|^(\.agents|\.claude|\.cursor|\.husky)\/|^docs\/ci-failures\/|^src\/.*\.test\.tsx?$)/;

export function isNonBrowserFile(file) {
  return NON_BROWSER_FILE_RE.test(file);
}

const CROSS_CUTTING_E2E_PATTERNS = [
  /^src\/shared\//,
  /^src\/types\//,
  /^e2e\//,
  /^vite\.config/,
  /^playwright\.config/,
  /^package/,
  /^\.github\/actions\//,
];

/**
 * The workflows that build and open no page; an edit to any other gets every browser test.
 * localCheckScope.test.ts fails when one of these gains a line it does not know.
 */
export const NO_PAGE_WORKFLOWS = ['codeql', 'crash-issues', 'dependabot-auto-merge', 'deploy-session-bff'].map(
  (name) => `.github/workflows/${name}.yml`,
);

/** True when a diff touches cross-cutting runtime/e2e code that warrants full browser smoke. */
export function needsFullE2eSmoke(files) {
  // A change that edits the list above cannot vouch for a workflow it also edits.
  const trusted = files.includes('scripts/lib/changedFiles.mjs') ? [] : NO_PAGE_WORKFLOWS;
  return files.some((f) => {
    if (isNonBrowserFile(f)) return false;
    if (f.startsWith('.github/workflows/')) return !trusted.includes(f);
    return CROSS_CUTTING_E2E_PATTERNS.some((re) => re.test(f));
  });
}

/**
 * Classify a changed-file list into CI e2e mode (`skip` | `scoped` | `full`).
 * Used by `scripts/ciE2eScope.mjs`.
 */
export function classifyCiE2eScope(changedFiles) {
  const files = changedFiles.filter(Boolean);
  if (files.length === 0) {
    return { mode: 'full', reason: 'No diff — full e2e smoke' };
  }
  const runtimeFiles = files.filter((f) => !isNonBrowserFile(f));
  if (runtimeFiles.length === 0) {
    return { mode: 'skip', reason: 'Docs, CI failure records, agent guidance, hooks, or unit tests only — no e2e' };
  }
  if (needsFullE2eSmoke(runtimeFiles)) {
    return { mode: 'full', reason: 'Cross-cutting changes — full e2e smoke' };
  }
  const hasNonApp = runtimeFiles.some((f) => !/^src\/[^/]+\//.test(f));
  const apps = new Set(
    runtimeFiles
      .map((f) => f.match(/^src\/([^/]+)\//)?.[1])
      .filter(Boolean),
  );
  if (!hasNonApp && apps.size > 0 && apps.size <= 3) {
    return { mode: 'scoped', reason: `Narrow app diff (${[...apps].sort().join(', ')}) — scoped e2e` };
  }
  return { mode: 'full', reason: 'Multi-app or non-app diff — full e2e smoke' };
}
