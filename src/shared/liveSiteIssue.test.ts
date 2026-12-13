import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
// @ts-expect-error -- plain .mjs script module, no types
import { planLiveSiteIssue, summarizeLiveReport } from '../../scripts/liveSiteIssue.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = path.join(ROOT, 'scripts/liveSiteIssue.mjs');

/**
 * What the live-site check (`.github/workflows/live-site.yml`) writes down. A scheduled check that
 * files nothing is off (docs/CI_CHECK_VALUE.md § The solo rule), and one that closes on a single
 * lucky green would open and close the same issue every night a CDN hiccups.
 */

/** A Playwright JSON report in the shape `playwright.live.config.ts` writes. */
function report({ withAnnotations = true } = {}) {
  const problem = (description: string) => ({ type: 'live-problem', description });
  return {
    errors: [],
    suites: [
      {
        title: 'liveSite.live.ts',
        specs: [
          { title: '/cats/ boots clean', tests: [{ status: 'expected', results: [{ annotations: [] }] }] },
          {
            title: '/ui/ boots clean',
            tests: [
              {
                status: 'unexpected',
                annotations: [],
                results: [
                  { annotations: [problem('stale first attempt')], errors: [] },
                  {
                    annotations: withAnnotations
                      ? [problem('console error: 404 (https://labs.tiffzhang.com/__regression/summary)')]
                      : [],
                    errors: [{ message: '\u001b[31mError: /ui/ should boot with no problems\u001b[39m\nexpect(received)' }],
                  },
                ],
              },
            ],
          },
          { title: '/encore/#/library boots clean', tests: [{ status: 'expected', results: [] }] },
        ],
      },
    ],
  };
}

describe('summarizeLiveReport', () => {
  it('lists failed routes with the problems from the last attempt', () => {
    expect(summarizeLiveReport(report())).toEqual({
      failed: [{ route: '/ui/', problems: ['console error: 404 (https://labs.tiffzhang.com/__regression/summary)'] }],
      passed: 2,
      setupErrors: [],
    });
  });

  it('falls back to the first line of the error, without colour codes', () => {
    expect(summarizeLiveReport(report({ withAnnotations: false })).failed[0].problems).toEqual([
      'Error: /ui/ should boot with no problems',
    ]);
  });

  it('returns null, not an empty result, when there is no report', () => {
    // An empty result would read as "every route passed" for a run that checked nothing.
    expect(summarizeLiveReport(null)).toBeNull();
    expect(summarizeLiveReport({ errors: [] })).toBeNull();
  });
});

describe('planLiveSiteIssue', () => {
  const base = { runUrl: 'https://github.com/tiffz/labs/actions/runs/9', baseUrl: 'https://labs.tiffzhang.com' };
  const red = summarizeLiveReport(report());

  it('opens an issue on the first red run', () => {
    const { action, body } = planLiveSiteIssue({ ...base, outcome: 'failure', openIssue: '', summary: red });
    expect(action).toBe('create');
    expect(body).toContain('`/ui/`');
    expect(body).toContain('__regression/summary');
    expect(body).toContain('2 route(s) passed');
    expect(body).toContain(base.runUrl);
  });

  it('comments on the open issue instead of opening a second one', () => {
    expect(planLiveSiteIssue({ ...base, outcome: 'failure', openIssue: '41', summary: red }).action).toBe('comment');
  });

  it('files a run that died before checking anything', () => {
    const { action, body } = planLiveSiteIssue({ ...base, outcome: 'failure', openIssue: '', summary: null });
    expect(action).toBe('create');
    expect(body).toMatch(/before it could check any route/);
  });

  it('keeps the issue open after one green run', () => {
    const plan = planLiveSiteIssue({ ...base, outcome: 'success', openIssue: '41', previousConclusion: 'failure' });
    expect(plan.action).toBe('none');
  });

  it('closes the issue after two green runs in a row', () => {
    const plan = planLiveSiteIssue({ ...base, outcome: 'success', openIssue: '41', previousConclusion: 'success' });
    expect(plan.action).toBe('close');
    expect(plan.body).toContain(base.runUrl);
  });

  it('does nothing when green with no issue open, or when the run was cancelled', () => {
    expect(planLiveSiteIssue({ ...base, outcome: 'success', openIssue: '', previousConclusion: 'success' }).action).toBe(
      'none',
    );
    expect(planLiveSiteIssue({ ...base, outcome: 'cancelled', openIssue: '41', summary: red }).action).toBe('none');
  });

  it('keeps the body under the GitHub limit however much breaks', () => {
    const many = {
      failed: Array.from({ length: 400 }, (_, i) => ({ route: `/app${i}/`, problems: ['x'.repeat(5000)] })),
      passed: 0,
      setupErrors: [],
    };
    const { body } = planLiveSiteIssue({ ...base, outcome: 'failure', openIssue: '', summary: many });
    expect(body.length).toBeLessThanOrEqual(65_536);
  });
});

describe('liveSiteIssue CLI', () => {
  it('prints the action and writes the body where the workflow reads it', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'live-site-issue-'));
    const reportPath = path.join(dir, 'report.json');
    const bodyPath = path.join(dir, 'body.md');
    writeFileSync(reportPath, JSON.stringify(report()));
    const action = execFileSync('node', [SCRIPT], {
      encoding: 'utf8',
      env: {
        ...process.env,
        OUTCOME: 'failure',
        REPORT: reportPath,
        OPEN_ISSUE: '',
        PREVIOUS_CONCLUSION: '',
        RUN_URL: 'https://example.test/run/1',
        BASE_URL: 'https://labs.tiffzhang.com',
        BODY_FILE: bodyPath,
        GITHUB_STEP_SUMMARY: '',
      },
    });
    expect(action).toBe('create');
    expect(readFileSync(bodyPath, 'utf8')).toContain('https://example.test/run/1');
  });

  it('treats a missing report file as a run that checked nothing', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'live-site-issue-'));
    const bodyPath = path.join(dir, 'body.md');
    const action = execFileSync('node', [SCRIPT], {
      encoding: 'utf8',
      env: { ...process.env, OUTCOME: 'failure', REPORT: path.join(dir, 'absent.json'), BODY_FILE: bodyPath },
    });
    expect(action).toBe('create');
    expect(readFileSync(bodyPath, 'utf8')).toMatch(/before it could check any route/);
  });
});
