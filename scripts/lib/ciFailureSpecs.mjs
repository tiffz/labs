/**
 * Which Playwright tests failed in CI, and whether the same one keeps failing.
 *
 * Why: from 2026-11-23 to 2026-12-14 one visual baseline (`[words] desktop`) failed six Dependabot
 * runs with the same 24,210-pixel diff. Each run was triaged alone, so a real change that needed
 * one verdict read as three weeks of flaky CI. Comparing runs is arithmetic, so a script does it.
 *
 * Pure parsing and grouping here; `readFailedSpecs` is the only part that calls GitHub.
 * Used by ci-health-report.mjs and ci-failure-summary.mjs. Guard: src/shared/ciFailureSpecs.test.ts.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;]*m/g;
const TIMESTAMP = /^\d{4}-\d\d-\d\dT\S+Z /;

/** `  1) [e2e] › e2e/smoke/x.spec.ts:69:3 › Suite › title ─────` */
const FAILURE_HEADING = /^\s+\d+\) \[([^\]]+)\] › (\S+?):\d+:\d+ › (.+?)\s*─*\s*$/;
const PIXEL_DIFF = /(\d+) pixels \(ratio [\d.]+ of all image pixels\) are different/;

/**
 * @param {string} log raw GitHub job log
 * @returns {{key: string, project: string, file: string, title: string, pixels: number | null}[]}
 */
export function parseFailedSpecs(log) {
  const found = new Map();
  let current = null;
  for (const raw of log.split('\n')) {
    const line = raw.replace(TIMESTAMP, '').replace(ANSI, '');
    const heading = FAILURE_HEADING.exec(line);
    if (heading) {
      const [, project, file, title] = heading;
      // No line number in the key: it moves whenever the spec file is edited.
      const key = `${file} › ${title}`;
      current = found.get(key) ?? { key, project, file, title, pixels: null };
      found.set(key, current);
      continue;
    }
    const diff = PIXEL_DIFF.exec(line);
    if (diff && current && current.pixels === null) current.pixels = Number(diff[1]);
  }
  return [...found.values()];
}

/** Pixel counts this close are the same diff: antialiasing moves a few pixels between runners. */
const SAME_DIFF_TOLERANCE = 0.01;

/**
 * Group failures by test across runs, most frequent first.
 *
 * @param {{runId: number, branch: string, specs: ReturnType<typeof parseFailedSpecs>}[]} runs
 */
export function groupRepeatFailures(runs) {
  const groups = new Map();
  for (const run of runs) {
    for (const spec of run.specs) {
      const g = groups.get(spec.key) ?? { key: spec.key, runIds: [], branches: new Set(), pixels: [] };
      g.runIds.push(run.runId);
      g.branches.add(run.branch);
      g.pixels.push(spec.pixels);
      groups.set(spec.key, g);
    }
  }
  return [...groups.values()]
    .map((g) => ({ key: g.key, runIds: g.runIds, branches: [...g.branches].sort(), ...judge(g) }))
    .sort((a, b) => b.runIds.length - a.runIds.length || a.key.localeCompare(b.key));
}

function judge({ runIds, branches, pixels }) {
  if (runIds.length > 1 && pixels.every((p) => p !== null)) {
    const min = Math.min(...pixels);
    const max = Math.max(...pixels);
    if (max - min <= max * SAME_DIFF_TOLERANCE) {
      const size = min === max ? `${max}` : `${min} to ${max}`;
      return {
        verdict: 'same-diff',
        advice: `Same ${size}-pixel diff every run: a real change that needs one verdict, not a flake. Use skill labs-visual-judge.`,
      };
    }
  }
  if (branches.size > 1) {
    return {
      verdict: 'many-branches',
      advice: `Fails on ${branches.size} branches. Compare the errors: the same one on branches that share no change means the test or the code on main is at fault (docs/FLAKY_TESTS.md).`,
    };
  }
  if (runIds.length > 1) {
    return { verdict: 'one-branch', advice: 'Fails repeatedly on one branch: suspect that branch’s change first.' };
  }
  return { verdict: 'once', advice: 'Failed once in this window.' };
}

/**
 * The ranking as Markdown. Says what it did not see: no readable logs, and runs that failed on
 * something other than a Playwright test, must not read as "nothing repeats".
 *
 * @param {Parameters<typeof groupRepeatFailures>[0]} runs
 */
export function formatRepeatFailures(runs, { limit = 10 } = {}) {
  if (runs.length === 0) return 'No verdict: no failed run’s logs could be read.';
  const repeats = groupRepeatFailures(runs).filter((g) => g.runIds.length > 1);
  const lines = repeats
    .slice(0, limit)
    .map((g) => `- **${g.runIds.length} runs** \`${g.key}\`\n  ${g.advice}\n  Runs: ${g.runIds.join(', ')}`);
  if (lines.length === 0) lines.push(`No Playwright test failed in more than one of the ${runs.length} run(s) read.`);
  const other = runs.filter((r) => r.specs.length === 0).map((r) => r.runId);
  if (other.length > 0) {
    lines.push(
      `- ${other.length} run(s) failed on something other than a Playwright test, so this list cannot rank them. ` +
        `Triage each with \`npm run report:ci-failure -- <run-id>\`: ${other.join(', ')}`,
    );
  }
  return lines.join('\n');
}

async function gh(args) {
  const { stdout } = await execFileAsync('gh', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  return stdout;
}

/**
 * Read the failed specs of each run from its job logs, a few runs at a time.
 *
 * A run whose logs cannot be read goes in `unreadable`. It must not become "no failed specs":
 * expired logs and a clean run would then look the same.
 *
 * @param {{databaseId: number, headBranch: string}[]} runs
 */
export async function readFailedSpecs(runs, { concurrency = 4 } = {}) {
  const read = [];
  const unreadable = [];
  const queue = [...runs];
  async function worker() {
    for (let run = queue.shift(); run; run = queue.shift()) {
      try {
        const base = 'repos/{owner}/{repo}/actions';
        const jobs = JSON.parse(await gh(['api', `${base}/runs/${run.databaseId}/jobs?per_page=100`])).jobs;
        const specs = new Map();
        for (const job of jobs.filter((j) => j.conclusion === 'failure')) {
          const log = await gh(['api', `${base}/jobs/${job.id}/logs`]);
          for (const spec of parseFailedSpecs(log)) specs.set(spec.key, spec);
        }
        read.push({ runId: run.databaseId, branch: run.headBranch, specs: [...specs.values()] });
      } catch (err) {
        unreadable.push({ runId: run.databaseId, reason: String(err.stderr || err.message).trim().split('\n')[0] });
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  read.sort((a, b) => b.runId - a.runId);
  return { read, unreadable };
}
