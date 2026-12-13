#!/usr/bin/env node
/**
 * What the live-site check writes down, and where (`.github/workflows/live-site.yml`).
 *
 * A scheduled check whose only output is a log is off (docs/CI_CHECK_VALUE.md § The solo rule), so
 * a red run opens one `live-site` issue, or comments on the open one, and lists what broke.
 *
 * Closing needs TWO green runs in a row. The probe crosses the internet to a CDN, and a failure
 * that comes and goes must not close and reopen the issue every night; one lucky green is not a fix.
 *
 * A run that died before it checked anything (no report) still files: a check that cannot run is
 * the check failing, and must not read as a quiet night.
 *
 * CLI (env in, action on stdout, body to $BODY_FILE, summary to $GITHUB_STEP_SUMMARY):
 *   OUTCOME=failure REPORT=test-results/live-report.json OPEN_ISSUE=12 PREVIOUS_CONCLUSION=success \
 *   RUN_URL=... BASE_URL=... BODY_FILE=body.md node scripts/liveSiteIssue.mjs
 * Unit tests: src/shared/liveSiteIssue.test.ts.
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const PROBLEM_ANNOTATION = 'live-problem';
/** GitHub rejects bodies over 65536 characters; leave room for the frame around the list. */
const MAX_BODY_CHARS = 60_000;
const MAX_PROBLEMS_PER_ROUTE = 5;
const MAX_PROBLEM_CHARS = 400;

// eslint-disable-next-line no-control-regex -- ANSI colour codes in Playwright error text
const ANSI = /\u001b\[[0-9;]*m/g;

function* walkSpecs(suites) {
  for (const suite of suites ?? []) {
    yield* suite.specs ?? [];
    yield* walkSpecs(suite.suites);
  }
}

/** The route a test title names: "/encore/#/library boots clean" → "/encore/#/library". */
function routeOf(title) {
  return title.replace(/ boots clean$/, '');
}

/** Problems from a failed test: the spec's annotations, else the first line of each error. The
 * last result is the one that counts if someone runs the check with `--retries`. */
function problemsOf(test) {
  const last = test.results?.[test.results.length - 1];
  const annotations = (last?.annotations ?? test.annotations ?? []).filter((a) => a.type === PROBLEM_ANNOTATION);
  const lines = annotations.length
    ? annotations.map((a) => a.description ?? '')
    : (last?.errors ?? []).map((e) => (e.message ?? '').replace(ANSI, '').split('\n')[0]);
  return [...new Set(lines.filter(Boolean))];
}

/**
 * Failed routes from a Playwright JSON report, or null when there is no report to read.
 * Null is not "no failures": the caller must treat it as a run that checked nothing.
 */
export function summarizeLiveReport(report) {
  if (!report || !Array.isArray(report.suites)) return null;
  const failed = [];
  let passed = 0;
  for (const spec of walkSpecs(report.suites)) {
    for (const test of spec.tests ?? []) {
      if (test.status === 'unexpected') failed.push({ route: routeOf(spec.title), problems: problemsOf(test) });
      else if (test.status === 'expected') passed += 1;
    }
  }
  const setupErrors = (report.errors ?? []).map((e) => (e.message ?? '').replace(ANSI, '').split('\n')[0]);
  return { failed, passed, setupErrors: setupErrors.filter(Boolean) };
}

function clip(text, max) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function failureBody({ summary, runUrl, baseUrl, trigger }) {
  const lines = [`The live-site check went red${trigger ? ` (${trigger})` : ''} against ${baseUrl}.`, ''];
  if (!summary) {
    lines.push('It failed before it could check any route: there is no test report. Read the run log.');
  } else {
    if (summary.failed.length) {
      lines.push(`**${summary.failed.length} route(s) failed:**`, '');
      for (const { route, problems } of summary.failed) {
        lines.push(`- \`${route}\``);
        for (const problem of problems.slice(0, MAX_PROBLEMS_PER_ROUTE)) {
          lines.push(`  - ${clip(problem, MAX_PROBLEM_CHARS).replace(/\n/g, ' ')}`);
        }
        if (problems.length > MAX_PROBLEMS_PER_ROUTE) {
          lines.push(`  - …and ${problems.length - MAX_PROBLEMS_PER_ROUTE} more`);
        }
      }
      lines.push('');
    }
    for (const error of summary.setupErrors) lines.push(`Setup error: ${clip(error, MAX_PROBLEM_CHARS)}`);
    if (!summary.failed.length && !summary.setupErrors.length) {
      lines.push('No route failed, so a step around the test run broke. Read the run log.');
    }
    lines.push(`${summary.passed} route(s) passed.`);
  }
  lines.push(
    '',
    `Run: ${runUrl}`,
    '',
    `Repro: \`LABS_LIVE_BASE_URL=${baseUrl} npx playwright test -c playwright.live.config.ts\`.`,
    'This issue closes itself after two green runs in a row.',
  );
  return clip(lines.join('\n'), MAX_BODY_CHARS);
}

/**
 * What to write down for one run.
 *
 * @param {object} input
 * @param {string} input.outcome  the test step's outcome: success | failure | cancelled | skipped
 * @param {string} [input.openIssue]  number of the open `live-site` issue, or empty
 * @param {string} [input.previousConclusion]  conclusion of the previous completed run on main
 * @returns {{ action: 'create' | 'comment' | 'close' | 'none', body: string }}
 */
export function planLiveSiteIssue({ outcome, openIssue, previousConclusion, summary, runUrl, baseUrl, trigger }) {
  if (outcome === 'failure') {
    return { action: openIssue ? 'comment' : 'create', body: failureBody({ summary, runUrl, baseUrl, trigger }) };
  }
  if (outcome !== 'success' || !openIssue) return { action: 'none', body: '' };
  if (previousConclusion !== 'success') return { action: 'none', body: '' };
  return { action: 'close', body: `Green twice in a row, most recently ${runUrl}. Closing.` };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const env = process.env;
  const report = env.REPORT && existsSync(env.REPORT) ? JSON.parse(readFileSync(env.REPORT, 'utf8')) : null;
  const summary = summarizeLiveReport(report);
  const { action, body } = planLiveSiteIssue({
    outcome: env.OUTCOME,
    openIssue: env.OPEN_ISSUE,
    previousConclusion: env.PREVIOUS_CONCLUSION,
    summary,
    runUrl: env.RUN_URL ?? '',
    baseUrl: env.BASE_URL ?? '',
    trigger: env.TRIGGER ?? '',
  });
  if (env.BODY_FILE) writeFileSync(env.BODY_FILE, body);
  if (env.GITHUB_STEP_SUMMARY) {
    const verdict = summary
      ? `${summary.passed} passed, ${summary.failed.length} failed`
      : 'no report';
    appendFileSync(env.GITHUB_STEP_SUMMARY, `## Live-site check\n\n${verdict}. Issue action: ${action}.\n\n${body}\n`);
  }
  process.stdout.write(action);
}
