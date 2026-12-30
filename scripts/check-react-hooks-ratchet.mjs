#!/usr/bin/env node
/**
 * React-hooks (React Compiler) per-file × per-rule ratchet.
 *
 * eslint-plugin-react-hooks v7 folded the React Compiler checks into
 * `recommended`, but 14 of them are `off` in eslint.config.js because enabling
 * even one there triggers Babel compilation across `src/` during `npm run lint`
 * (>4 min cold vs ~45s without). Several are real correctness debt:
 * `set-state-in-effect` and `refs` are the stale-state / read-during-render bug
 * class the tournament kept rediscovering.
 *
 * This re-runs those 14 rules as errors and enforces per-file × per-rule
 * monotonic bounds (same shape as `check-css-important` and
 * `check-knip-exports-ratchet`):
 * - No file may gain a violation on any rule (files absent from `byFile` are pinned at 0).
 * - No 0-count rule may regress, even if another file or rule dropped.
 * - `--changed` (used by `npm run verify:quick`) checks only changed `src/**\/*.{ts,tsx}`
 *   files against `byFile` so cold checkouts stay fast (~3s instead of ~4 min), while
 *   `npm run presubmit` and CI run the full `src/` scan with `--cache`.
 *
 *   node scripts/check-react-hooks-ratchet.mjs            # full per-file × per-rule check
 *   node scripts/check-react-hooks-ratchet.mjs --changed  # check changed src files only
 *   node scripts/check-react-hooks-ratchet.mjs --update   # ratchet baseline down (never raises)
 *
 * NOTE: lint `src` (or `src/**\/*.{ts,tsx}`), NOT `.` — the react-hooks plugin is only
 * registered for `src/**\/*.{ts,tsx}`, so `eslint .` with these --rule overrides crashes.
 */
import { execFileSync, execSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = process.cwd();
const baselinePath = path.join(root, 'scripts', 'react-hooks-baseline.json');
const update = process.argv.includes('--update');
const changedOnly = process.argv.includes('--changed');

// The 14 React Compiler rules held `off` in eslint.config.js (enabling even one
// there triggers Babel compilation across `src/` during `npm run lint`). This
// script enforces every file × rule individually so 0-count rules stay hard-pinned
// at 0 and debt can neither trade across rules nor migrate silently across files.
export const RULES = [
  'static-components',
  'use-memo',
  'preserve-manual-memoization',
  'immutability',
  'globals',
  'refs',
  'set-state-in-effect',
  'error-boundaries',
  'purity',
  'set-state-in-render',
  'config',
  'gating',
  'incompatible-library',
  'unsupported-syntax',
].map((r) => `react-hooks/${r}`);

function toPosixRel(absPath, cwd = root) {
  return path.relative(cwd, absPath).split(path.sep).join('/');
}

/** Aggregate per-rule totals and overall total from a `byFile` map. */
export function summarizeByFile(byFile, rules = RULES) {
  const byRule = Object.fromEntries(rules.map((r) => [r, 0]));
  const sortedByFile = {};
  for (const file of Object.keys(byFile).sort((a, b) => a.localeCompare(b))) {
    const fileRules = byFile[file];
    const clean = {};
    for (const r of Object.keys(fileRules).sort((a, b) => a.localeCompare(b))) {
      const count = fileRules[r] ?? 0;
      if (count > 0 && byRule[r] !== undefined) {
        clean[r] = count;
        byRule[r] += count;
      }
    }
    if (Object.keys(clean).length > 0) sortedByFile[file] = clean;
  }
  const total = Object.values(byRule).reduce((a, b) => a + b, 0);
  return { total, byRule, byFile: sortedByFile };
}

/**
 * Violations that rose above the baseline.
 * Enforces per-file × per-rule bounds whenever `baseline.byFile` exists (including
 * `--changed` runs), plus aggregate `byRule` bounds on full scans.
 */
export function findReactHooksRegressions(current, baseline, rules = RULES, { changedOnly: scoped = false } = {}) {
  const worse = [];
  if (baseline?.byFile && current?.byFile) {
    for (const file of Object.keys(current.byFile).sort((a, b) => a.localeCompare(b))) {
      const curRules = current.byFile[file] ?? {};
      const baseRules = baseline.byFile[file] ?? {};
      for (const r of rules) {
        const now = curRules[r] ?? 0;
        const allowed = baseRules[r] ?? 0;
        if (now > allowed) worse.push(`${file} (${r}): ${now} (was ${allowed})`);
      }
    }
    if (scoped) return worse;
  }
  if (!scoped) {
    for (const r of rules) {
      const now = current.byRule?.[r] ?? 0;
      const allowed = baseline.byRule?.[r] ?? 0;
      if (now > allowed && !worse.some((line) => line.includes(`(${r}):`))) {
        worse.push(`${r}: ${now} (was ${allowed})`);
      }
    }
  }
  return worse;
}

/**
 * Monotonic per-file × per-rule tightening: each file/rule pair can only move
 * down, never up. Files that reach 0 drop out. When migrating from a legacy
 * baseline that lacks `byFile`, initializes `byFile` from `current` while still
 * capping aggregate `byRule` monotonically.
 */
export function tightenBaseline(current, baseline, rules = RULES) {
  if (baseline == null || !baseline.byFile) {
    return summarizeByFile(current.byFile ?? {}, rules);
  }
  const nextByFile = {};
  for (const [file, curRules] of Object.entries(current.byFile ?? {})) {
    const baseRules = baseline.byFile[file] ?? {};
    const nextRules = {};
    for (const r of rules) {
      const now = curRules[r] ?? 0;
      const prev = baseRules[r] ?? 0;
      const capped = Math.min(now, prev);
      if (capped > 0) nextRules[r] = capped;
    }
    if (Object.keys(nextRules).length > 0) nextByFile[file] = nextRules;
  }
  return summarizeByFile(nextByFile, rules);
}

/** Changed `src/**\/*.{ts,tsx}` files since `origin/main` (including working tree), or `null` if git is unavailable. */
export function listChangedSrcFiles(cwd = root) {
  try {
    let base = 'origin/main';
    try {
      execSync('git rev-parse --verify origin/main', { cwd, stdio: 'ignore' });
    } catch {
      base = 'HEAD~1';
    }
    const committed = execSync(`git diff --name-only ${base}...HEAD`, { cwd, encoding: 'utf8' });
    const working = execSync('git diff --name-only HEAD', { cwd, encoding: 'utf8' });
    const untracked = execSync('git ls-files --others --exclude-standard', { cwd, encoding: 'utf8' });
    const files = new Set(
      `${committed}\n${working}\n${untracked}`
        .split('\n')
        .map((s) => s.trim())
        .filter((f) => /^src\/.*\.tsx?$/.test(f) && existsSync(path.join(cwd, f))),
    );
    return [...files].sort((a, b) => a.localeCompare(b));
  } catch {
    return null;
  }
}

function countViolations(targets = null) {
  const ruleOverride = JSON.stringify(Object.fromEntries(RULES.map((r) => [r, 'error'])));
  const args = targets
    ? ['eslint', ...targets, '--rule', ruleOverride, '--format', 'json']
    : [
        'eslint',
        'src',
        '--rule',
        ruleOverride,
        '--cache',
        '--cache-location',
        '.cache/eslint/react-hooks',
        '--cache-strategy',
        'content',
        '--format',
        'json',
      ];
  let out = '';
  try {
    // eslint exits non-zero when it reports errors; JSON is on stdout regardless.
    // Full runs use --cache (content strategy) in a separate cache-location from
    // `npm run lint` because this run uses different --rule overrides.
    out = execFileSync('npx', args, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 64 * 1024 * 1024,
      // An uncached full scan needs almost Node's default 4 GB, and crashed there on 2026-12-28.
      env: { ...process.env, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --max-old-space-size=6144`.trim() },
    });
  } catch (e) {
    out = `${e.stdout ?? ''}`;
    if (!out.trim()) {
      console.error('check:react-hooks-ratchet: eslint produced no JSON — real crash, not lint errors:');
      console.error(`${e.stderr ?? e.message}`);
      process.exit(2);
    }
  }
  const results = JSON.parse(out);
  const byFile = {};
  const ruleSet = new Set(RULES);
  for (const file of results) {
    const rel = toPosixRel(file.filePath);
    for (const msg of file.messages) {
      if (msg.ruleId && ruleSet.has(msg.ruleId)) {
        byFile[rel] ??= {};
        byFile[rel][msg.ruleId] = (byFile[rel][msg.ruleId] ?? 0) + 1;
      }
    }
  }
  return summarizeByFile(byFile);
}

// Read-or-null in one syscall (no existsSync-then-read TOCTOU race — js/file-system-race).
function readBaseline() {
  try {
    return JSON.parse(readFileSync(baselinePath, 'utf8'));
  } catch {
    return null;
  }
}

function writeBaseline(counts) {
  const summary = summarizeByFile(counts.byFile ?? {});
  writeFileSync(
    baselinePath,
    `${JSON.stringify(
      {
        total: summary.total,
        byRule: summary.byRule,
        byFile: summary.byFile,
        note: 'Per-file × per-rule React-compiler react-hooks ratchet across src (14 rules held off in eslint.config.js to keep lint fast). Ratchet DOWN only. Regenerate: node scripts/check-react-hooks-ratchet.mjs --update',
      },
      null,
      2,
    )}\n`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const baseline = readBaseline();

  if (changedOnly && !update && baseline?.byFile) {
    const targets = listChangedSrcFiles();
    if (targets !== null) {
      if (targets.length === 0) {
        console.log('check:react-hooks-ratchet (--changed): ok (0 changed src files).');
        process.exit(0);
      }
      const current = countViolations(targets);
      const worse = findReactHooksRegressions(current, baseline, RULES, { changedOnly: true });
      if (worse.length > 0) {
        console.error(
          `::error title=React-hooks ratchet (--changed)::violations grew in changed files:\n- ${worse.join('\n- ')}\n` +
            'Fix the new violation (these are React Compiler correctness rules), do NOT raise the baseline.',
        );
        process.exit(1);
      }
      console.log(
        `check:react-hooks-ratchet (--changed): ok (${targets.length} changed src file(s), ${current.total} existing violations within baseline).`,
      );
      process.exit(0);
    }
  }

  const current = countViolations();

  if (baseline == null || update) {
    const next = tightenBaseline(current, baseline);
    writeBaseline(next);
    const fileCount = Object.keys(next.byFile).length;
    console.log(
      `check:react-hooks-ratchet: baseline = ${next.total} violations across ${fileCount} files (current ${current.total}).`,
    );
    process.exit(0);
  }

  const worse = findReactHooksRegressions(current, baseline);
  if (worse.length > 0 || current.total > baseline.total) {
    console.error(
      `::error title=React-hooks ratchet::${current.total} react-hooks violations (baseline ${baseline.total}).\n` +
        `Regressions:\n- ${(worse.length ? worse : ['total only']).join('\n- ')}\n` +
        'Fix the new violation (these are React Compiler correctness rules), do NOT raise the baseline.',
    );
    process.exit(1);
  }
  if (current.total < baseline.total) {
    console.warn(
      `check:react-hooks-ratchet: ${current.total} violations < baseline ${baseline.total} — nice. ` +
        `Lower the baseline: node scripts/check-react-hooks-ratchet.mjs --update`,
    );
  }
  const fileCount = Object.keys(current.byFile).length;
  console.log(
    `check:react-hooks-ratchet: ${current.total} react-hooks violations across ${fileCount} files (baseline ${baseline.total}, per-file × per-rule).`,
  );
}

