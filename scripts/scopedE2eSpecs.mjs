import { readdirSync } from 'node:fs';
import { QUARANTINE_TAG } from './e2eQuarantine.mjs';

/**
 * Smoke specs named for an app (`e2e/smoke/<app>-*.spec.ts`) belong to that app's scoped run with no
 * list to edit. A hand-maintained list drifted (specs added but never listed, so they never ran on
 * that app's PRs) and was the one file every e2e-adding PR touched, so parallel PRs conflicted on it.
 * Cross-app specs and `src/<app>/e2e` specs stay explicit in `run-scoped-e2e.mjs`.
 */

/** Named for an app but deliberately not in its per-PR run, with the reason. */
export const SCOPED_SMOKE_EXCLUDE = {
  // Performance floor: noisy on a loaded laptop, so it runs in CI's full smoke and by hand
  // (docs/PERFORMANCE.md), not in every presubmit (#213).
  'e2e/smoke/encore-typing-latency.spec.ts': 'perf floor; full smoke only',
};

/** `e2e/smoke/<app>-*.spec.ts` (repo-relative), minus exclusions, sorted. `root` is the repo root. */
export function derivedAppSmokeSpecs(app, root = '.') {
  return readdirSync(`${root}/e2e/smoke`)
    .filter((f) => f.startsWith(`${app}-`) && f.endsWith('.spec.ts'))
    .map((f) => `e2e/smoke/${f}`)
    .filter((path) => !(path in SCOPED_SMOKE_EXCLUDE))
    .sort();
}

/** An app's full scoped list: its derived smokes, then its explicit entries, without duplicates. */
export function scopedSpecsForApp(app, explicit, root = '.') {
  const derived = derivedAppSmokeSpecs(app, root);
  const explicitStrings = new Set(explicit.filter((e) => typeof e === 'string'));
  return [...derived.filter((path) => !explicitStrings.has(path)), ...explicit];
}

/** Between the parts of a `--test-list` line. Playwright splits on it, so no title may hold one. */
const SEPARATOR = String.fromCharCode(0x203a);

/**
 * One `--test-list` for every spec of a scoped run, so Playwright starts once instead of once per spec.
 *
 * An entry that matches no test is reported in `unmatched`: a renamed spec or an outdated grep must
 * fail the run, and Playwright itself says nothing about a list line that matches nothing.
 *
 * @param {(string | { file: string, grep: string })[]} entries
 * @param {ReturnType<typeof import('./e2eReach.mjs').listedTests>} tests everything Playwright discovers
 */
export function scopedTestList(entries, tests) {
  const lines = new Set();
  const selected = new Set();
  const unmatched = [];
  for (const entry of entries) {
    const { file, grep } = typeof entry === 'string' ? { file: entry, grep: null } : entry;
    // Playwright's own --grep ignores case.
    const pattern = grep && new RegExp(grep, 'i');
    const hits = tests.filter((t) => t.project === 'e2e' && t.file === file && (!pattern || pattern.test(t.grepTitle)));
    if (hits.length === 0) unmatched.push(grep ? `${file} --grep "${grep}"` : file);
    for (const t of hits) {
      selected.add(t);
      const titles = pattern ? t.titles : [];
      if (titles.some((title) => title.includes(SEPARATOR) || title !== title.trim())) {
        throw new Error(`A test list cannot name "${t.title}" in ${file}. Take ${SEPARATOR} and outer spaces out of its title.`);
      }
      lines.add(['[e2e]', file, ...titles].join(` ${SEPARATOR} `));
    }
  }
  return {
    lines: [...lines],
    unmatched,
    count: [...selected].filter((t) => !t.tags.includes(QUARANTINE_TAG)).length,
  };
}
