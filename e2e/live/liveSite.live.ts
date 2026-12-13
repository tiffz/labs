/**
 * Every smoke route on the deployed site boots clean.
 *
 * Runs only under `playwright.live.config.ts`. The `.live.ts` suffix keeps it out of the main
 * config and out of `src/shared/e2eNetworkIsolation.test.ts`, which exists to stop specs reaching
 * real hosts: reaching the real host is this file's job, so it takes `test` from Playwright.
 *
 * Routes come from the same registry as `e2e/smoke/app-shells.spec.ts`, so a new app is checked
 * here by existing. A route fails on any of:
 * - an HTTP error for the page itself
 * - the wrong title, or the registry's selector never showing
 * - an uncaught page error, or anything logged with `console.error`
 * - the shared error screen (`LabsErrorBoundary`)
 * - an empty `#root`
 */
import { expect, test, type Page } from '@playwright/test';
import { SMOKE_ROUTE_SPECS } from '../routeRegistry';

/**
 * GA4 counts every page load as a visit. Answering its hosts here keeps a nightly run out of the
 * owner's traffic, and a 204 (unlike an abort) logs no console error of its own.
 */
const ANALYTICS_HOSTS = /^https:\/\/(?:www\.)?(?:googletagmanager|google-analytics)\.com\//;

/** Time after the shell shows for lazy chunks and mount effects to throw. */
const SETTLE_MS = 2_000;

/** Live network is slower than a local dev server; the registry's override wins when set. */
const DEFAULT_VISIBLE_TIMEOUT_MS = 15_000;

/**
 * A query string the CDN has never seen, so it serves the HTML just deployed. GitHub Pages caches
 * HTML for ten minutes, and a run right after a deploy would otherwise test the previous build.
 */
const CACHE_BUST = `liveCheck=${Date.now()}`;

/**
 * The full URL to load. Joined as strings on purpose: `page.goto('/cats/')` resolves against the
 * base URL's ORIGIN, so a base with a path (`https://host/prefix`) silently checked the root site.
 */
function liveUrl(baseUrl: string, route: string): string {
  const hashAt = route.indexOf('#');
  const head = hashAt === -1 ? route : route.slice(0, hashAt);
  const hash = hashAt === -1 ? '' : route.slice(hashAt);
  return `${baseUrl.replace(/\/+$/, '')}${head}${head.includes('?') ? '&' : '?'}${CACHE_BUST}${hash}`;
}

/**
 * Load the page, once more if the network or the CDN failed it (a thrown navigation or a 5xx).
 * Anything the page itself does wrong is never retried: a crash on every other load must fail.
 * `problems` is cleared before the second try so the first try's failed loads do not count.
 * Returns the HTTP status, or 0 when both tries failed to navigate.
 */
async function gotoThroughNetworkBlips(page: Page, url: string, problems: string[]): Promise<number> {
  let lastError = '';
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    problems.length = 0;
    try {
      const status = (await page.goto(url))?.status() ?? 0;
      if (status < 500 || attempt === 2) return status;
      lastError = `HTTP ${status}`;
    } catch (err) {
      lastError = (err as Error).message.split('\n')[0];
    }
  }
  problems.push(`the page did not load: ${lastError}`);
  return 0;
}

/** Annotation type `scripts/liveSiteIssue.mjs` reads back out of the JSON report. */
const PROBLEM_ANNOTATION = 'live-problem';

for (const spec of SMOKE_ROUTE_SPECS) {
  test(`${spec.route} boots clean`, async ({ page, context, baseURL }) => {
    await context.route(ANALYTICS_HOSTS, (route) => route.fulfill({ status: 204, body: '' }));

    // One plain sentence per problem: these lines become the issue body, so they are written for
    // a person, not as an assertion diff.
    const problems: string[] = [];
    page.on('pageerror', (err) => problems.push(`uncaught error: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() !== 'error') return;
      // "Failed to load resource" names no URL in its text; the location does.
      const url = msg.location().url;
      problems.push(`console error: ${msg.text()}${url ? ` (${url})` : ''}`);
    });
    const unless = async (problem: string, check: Promise<unknown>) => {
      try {
        await check;
      } catch {
        problems.push(problem);
      }
    };

    const status = await gotoThroughNetworkBlips(page, liveUrl(baseURL ?? '', spec.route), problems);
    if (status >= 400) problems.push(`the page returned HTTP ${status}`);
    await unless(`the title does not match ${spec.title}`, expect(page).toHaveTitle(spec.title));
    await unless(
      `${spec.visibleSelector} never became visible`,
      expect(page.locator(spec.visibleSelector).first()).toBeVisible({
        timeout: spec.smokeVisibleTimeoutMs ?? DEFAULT_VISIBLE_TIMEOUT_MS,
      }),
    );

    await page.waitForTimeout(SETTLE_MS);

    const errorScreen = page.locator('.labs-error-boundary-page');
    if ((await errorScreen.count()) > 0) {
      const text = (await errorScreen.first().innerText()).replace(/\s+/g, ' ').trim();
      problems.push(`the error screen is showing: ${text.slice(0, 300)}`);
    }
    const rootChildren = await page.evaluate(() => document.getElementById('root')?.childElementCount ?? null);
    if (rootChildren === 0) problems.push('#root is empty');

    for (const problem of problems) {
      test.info().annotations.push({ type: PROBLEM_ANNOTATION, description: problem });
    }
    expect(problems, `${spec.route} should boot with no problems`).toEqual([]);
  });
}
