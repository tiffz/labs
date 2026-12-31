/**
 * Files that keep needing fixes: three or more within any 14 days. The next bug there is likely the
 * same one, so look for the shared cause (skill labs-architecture-audit).
 * Guard: src/shared/fixClusters.test.ts.
 */
import { execFileSync } from 'node:child_process';

const WINDOW_DAYS = 14;
const MIN_FIXES = 3;
const DAY_S = 86_400;

/** `fix: …`, `fix(app): …`, and the older `Fix the …`. One squashed pull request is one commit. */
const FIX = /^fix\b/i;

/** Files a fix changes without the file itself having been wrong. Specs stay in: a flaky one shows here. */
const NOT_THE_FAULT = [
  // Docs: a fix updates the page that describes it.
  /^docs\//,
  /\.mdc?$/,
  // Lockfiles: npm rewrites them for any dependency change.
  /(^|\/)package-lock\.json$/,
  // Generated: a script rewrites these whenever something else changes.
  /(^|\/)generated[^/]*\.ts$/,
  /baseline[^/]*\.json$/i,
  /snapshots(__)?\//,
  /^public\/muscle\/models\//,
];

/**
 * @param {{at: number, subject: string, files: string[]}[]} commits `at` in seconds
 * @param {number} since only clusters whose latest fix landed at or after this, in seconds
 * @returns {{file: string, fixes: number, from: number, to: number}[]} each file's busiest window
 */
export function fixClusters(commits, since = 0) {
  const byFile = new Map();
  for (const { at, subject, files } of commits) {
    if (!FIX.test(subject)) continue;
    for (const file of files) {
      if (NOT_THE_FAULT.some((p) => p.test(file))) continue;
      if (!byFile.has(file)) byFile.set(file, []);
      byFile.get(file).push(at);
    }
  }
  const clusters = [];
  for (const [file, times] of byFile) {
    times.sort((a, b) => a - b);
    let best = { fixes: 0 };
    for (const to of times.filter((t) => t >= since)) {
      const inside = times.filter((t) => t <= to && to - t <= WINDOW_DAYS * DAY_S);
      if (inside.length >= best.fixes) best = { file, fixes: inside.length, from: inside[0], to };
    }
    if (best.fixes >= MIN_FIXES) clusters.push(best);
  }
  return clusters.sort((a, b) => b.fixes - a.fixes || a.file.localeCompare(b.file));
}

/** Clusters whose latest fix landed in the last `days`. Throws on a shallow clone, which hides fixes. */
export function recentFixClusters(days, { cwd = '.', now = Date.now() } = {}) {
  // Inside a git hook, an inherited GIT_DIR would win over `cwd`.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
  const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (git('rev-parse', '--is-shallow-repository').trim() === 'true')
    throw new Error('this clone is shallow, so older fixes are missing. Run `git fetch --unshallow --filter=blob:none`');
  const since = Math.floor(now / 1000) - days * DAY_S;
  const log = git(
    ...['-c', 'core.quotePath=false', 'log', '--first-parent', '--no-renames', '--name-only'],
    ...[`--since=${since - WINDOW_DAYS * DAY_S}`, '--format=%x00%ct %s'],
  );
  const commits = log
    .split('\0')
    .slice(1)
    .map((entry) => {
      const [head, ...files] = entry.split('\n').filter(Boolean);
      const [, at, subject] = /^(\d+) (.*)$/.exec(head);
      return { at: Number(at), subject, files };
    });
  return fixClusters(commits, since);
}

/** Markdown for the weekly report. */
export function formatFixClusters(clusters, { limit = 10 } = {}) {
  if (clusters.length === 0) return `No file had ${MIN_FIXES} or more fixes in ${WINDOW_DAYS} days.`;
  const day = (s) => new Date(s * 1000).toISOString().slice(0, 10);
  const lines = clusters
    .slice(0, limit)
    .map((c) => `| \`${c.file}\` | ${c.fixes} | ${day(c.from)} to ${day(c.to)} |`);
  return [
    `**${clusters.length} file(s)** had ${MIN_FIXES} or more fixes in ${WINDOW_DAYS} days. Look for the cause they share: skill labs-architecture-audit.`,
    '',
    '| File | Fixes | When |',
    '| --- | --- | --- |',
    ...lines,
    ...(clusters.length > limit ? ['', `The other ${clusters.length - limit} had ${clusters[limit].fixes} or fewer.`] : []),
  ].join('\n');
}
