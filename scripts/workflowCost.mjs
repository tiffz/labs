#!/usr/bin/env node
/**
 * Every workflow stays free and bounded, and none hides a failed command behind `tee`. Runs inside
 * `check:workflows` (presubmit and CI).
 *
 * This repo is public, so GitHub's standard runners cost nothing. Larger runners are billed even on
 * public repos, and a hung job runs for 6 hours by default. The rules:
 *
 * - `runs-on` is a runner on FREE_RUNNERS.
 * - every job sets `timeout-minutes`, at most MAX_TIMEOUT_MINUTES.
 * - every upload-artifact step sets `retention-days`, at most MAX_RETENTION_DAYS (default: 90).
 * - a workflow that runs on pull requests cancels the run a newer push replaced.
 * - a schedule fires at most once an hour.
 * - a script that pipes into `tee` sets pipefail first, so the step fails when the command does.
 *
 * Line-based, like scripts/e2eReach.mjs: the repo has no YAML parser dependency. So it fails on any
 * job it cannot read, instead of passing over it. Unit tests: src/shared/ciCost.test.ts.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FREE_RUNNERS = ['ubuntu-latest'];
export const MAX_TIMEOUT_MINUTES = 45;
export const MAX_RETENTION_DAYS = 14;

const indentOf = (line) => line.search(/\S/);

/** Blank out comments, keeping line numbers. A `#` starts one at line start or after a space. */
function withoutComments(text) {
  return text.split('\n').map((line) => line.replace(/(^|\s)#.*$/, '').trimEnd());
}

/** A top-level key's value and indented block, as lines. Null when the key is absent. */
function topLevelBlock(lines, key) {
  const start = lines.findIndex((l) => new RegExp(`^(['"]?)${key}\\1:`).test(l));
  if (start === -1) return null;
  let end = start + 1;
  while (end < lines.length && !/^\S/.test(lines[end])) end += 1;
  return lines.slice(start, end);
}

/** `[{ name, body }]`, or a problem string for a line that is not a plain `  job-name:`. */
function readJobs(lines) {
  const block = topLevelBlock(lines, 'jobs');
  if (block === null || block[0] !== 'jobs:') return { jobs: [], unreadable: ['jobs:'] };
  const jobs = [];
  const unreadable = [];
  for (const line of block.slice(1)) {
    if (line === '') continue;
    if (indentOf(line) <= 2) {
      const name = line.match(/^ {2}([\w-]+):$/)?.[1];
      if (name) jobs.push({ name, body: [] });
      else unreadable.push(line.trim());
    } else {
      jobs.at(-1)?.body.push(line);
    }
  }
  return { jobs, unreadable };
}

const jobField = (body, key) =>
  body.map((l) => l.match(new RegExp(`^ {4}${key}:\\s*(.*)$`))?.[1]).find((v) => v !== undefined);

/** Where the block that starts at line `i` ends: the next line indented no deeper than `indent`. */
function blockEnd(lines, i, indent) {
  let end = i + 1;
  while (end < lines.length && (lines[end] === '' || indentOf(lines[end]) > indent)) end += 1;
  return end;
}

/** The lines of the step that line `i` is in. */
function stepAround(lines, i) {
  let start = i;
  while (start > 0 && !/^\s*- /.test(lines[start])) start -= 1;
  return lines.slice(start, blockEnd(lines, i, indentOf(lines[start])));
}

/** Upload steps that keep their files too long. Also used on composite actions. */
export function artifactProblems(text) {
  const lines = withoutComments(text);
  const problems = [];
  lines.forEach((line, i) => {
    if (!/uses:\s*['"]?actions\/upload-artifact@/.test(line)) return;
    const days = stepAround(lines, i).join('\n').match(/^\s*retention-days:\s*(\S+)$/m)?.[1];
    if (days === undefined) {
      problems.push(`line ${i + 1}: upload-artifact needs retention-days (max ${MAX_RETENTION_DAYS}; the default is 90)`);
    } else if (!/^\d+$/.test(days) || Number(days) < 1 || Number(days) > MAX_RETENTION_DAYS) {
      problems.push(`line ${i + 1}: retention-days is ${days}; use 1 to ${MAX_RETENTION_DAYS}`);
    }
  });
  return problems;
}

const PIPE_INTO_TEE = /(?<!\|)\|&?[\s\\]*(?:sudo\s+)?tee\b/g;
const SET_PIPEFAIL = /^[^#\n]*\bset\s[^\n;&|]*?([-+])\w*o\s+pipefail\b/gm;

/**
 * Scripts that pipe into `tee` while pipefail is off: the step then reports how tee ended, not how the
 * command did. GitHub turns pipefail on by itself only for a step with `shell: bash`. Also used on
 * composite actions.
 */
function pipeProblems(text) {
  const lines = withoutComments(text);
  // Only whole-line comments go: a `#` further in is often inside quotes, as in `--title "PR #5" | tee x`.
  const scriptLines = text.split('\n').map((line) => line.replace(/^\s*#.*$/, ''));
  const problems = [];
  lines.forEach((line, i) => {
    const column = line.match(/^(\s*(?:- +)?)run:/)?.[1].length;
    if (column === undefined) return;
    // The bar in `run: |` opens a YAML block; it is not a pipe.
    const first = scriptLines[i].replace(/run:\s*[|>][-+\d]*\s*$/, '');
    const script = [first, ...scriptLines.slice(i + 1, blockEnd(lines, i, column))].join('\n');
    const bash = stepAround(lines, i).some((l) => /^shell:\s*(['"]?)bash\1$/.test(l.slice(column)));
    const off = [...script.matchAll(PIPE_INTO_TEE)].some(({ index }) => {
      const last = [...script.slice(0, index).matchAll(SET_PIPEFAIL)].at(-1);
      return last ? last[1] === '+' : !bash;
    });
    if (off) problems.push(`line ${i + 1}: pipes into tee, so put "set -o pipefail" before it (or a failed command passes)`);
  });
  return problems;
}

/** The rules a composite action shares with a workflow. */
const stepProblems = (text) => [...artifactProblems(text), ...pipeProblems(text)];

export function workflowProblems(text) {
  const lines = withoutComments(text);
  const problems = stepProblems(text);

  const { jobs, unreadable } = readJobs(lines);
  for (const line of unreadable) problems.push(`cannot read "${line}"; write each job as "  name:" on its own line`);
  if (jobs.length === 0) problems.push('found no jobs');
  for (const { name, body } of jobs) {
    const runner = jobField(body, 'runs-on');
    if (!FREE_RUNNERS.includes(runner)) {
      problems.push(
        `job ${name}: runs-on is ${runner || 'missing or not on one line'}; only ${FREE_RUNNERS.join(', ')} is known to be free`,
      );
    }
    const timeout = jobField(body, 'timeout-minutes');
    if (timeout === undefined) {
      problems.push(`job ${name}: needs timeout-minutes (a hung job runs for 6 hours by default)`);
    } else if (!/^\d+$/.test(timeout) || Number(timeout) < 1 || Number(timeout) > MAX_TIMEOUT_MINUTES) {
      problems.push(`job ${name}: timeout-minutes is ${timeout}; use 1 to ${MAX_TIMEOUT_MINUTES}`);
    }
  }

  const triggers = topLevelBlock(lines, 'on')?.join('\n');
  if (!triggers) {
    problems.push('found no "on:" block');
    return problems;
  }
  if (/\bpull_request(_target)?\b/.test(triggers)) {
    const cancel = topLevelBlock(lines, 'concurrency')?.join('\n').match(/^ {2}cancel-in-progress:\s*(.+)$/m)?.[1];
    if (!cancel || cancel === 'false') {
      problems.push('runs on pull requests, so it needs a top-level concurrency group with cancel-in-progress');
    }
  }
  for (const [, cron] of triggers.matchAll(/cron:\s*['"]?([^'"\n]+)/g)) {
    if (!/^\d{1,2}\s/.test(cron)) problems.push(`cron "${cron}" fires more than once an hour`);
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const workflowDir = path.join(root, '.github/workflows');
  const actionDir = path.join(root, '.github/actions');
  const isYaml = (f) => /\.ya?ml$/.test(f);
  const workflows = readdirSync(workflowDir).filter(isYaml);
  const failures = workflows.flatMap((f) =>
    workflowProblems(readFileSync(path.join(workflowDir, f), 'utf8')).map((p) => `${f}: ${p}`),
  );
  const actions = existsSync(actionDir) ? readdirSync(actionDir, { recursive: true }).filter(isYaml) : [];
  for (const f of actions) {
    failures.push(...stepProblems(readFileSync(path.join(actionDir, f), 'utf8')).map((p) => `${f}: ${p}`));
  }
  if (workflows.length === 0) failures.push('found no workflow files');
  if (failures.length > 0) {
    console.error('workflow cost: these could waste runner time, cost money, or hide a failure.\n');
    for (const f of failures) console.error(`  - ${f}`);
    console.error('\nRules: scripts/workflowCost.mjs and docs/CI_PATH_SCOPING.md § Runner budget.');
    process.exit(1);
  }
  console.log(`workflow cost: ok (${workflows.length} workflows on free runners, all bounded)`);
}
