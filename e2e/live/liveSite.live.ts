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
import { expect, test, type BrowserContext } from '@playwright/test';
import { SMOKE_ROUTE_SPECS, type RouteSpec } from '../routeRegistry';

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

/** Pause before the second try, for a CDN fault to pass. */
const RETRY_DELAY_MS = 5_000;

/** Annotation type `scripts/liveSiteIssue.mjs` reads back out of the JSON report. */
const PROBLEM_ANNOTATION = 'live-problem';

type Visit = {
  /** One plain sentence per problem: these become the issue body, so they are written for a person. */
  problems: string[];
  /** Requests to our own host that the network or the CDN failed: a 5xx, or no response at all. */
  hostFaults: string[];
};

/** Load the route once, in its own page, and write down everything wrong with it. */
async function visit(context: BrowserContext, baseUrl: string, spec: RouteSpec): Promise<Visit> {
  const page = await context.newPage();
  const url = liveUrl(baseUrl, spec.route);
  const host = new URL(url).host;
  const problems: string[] = [];
  const hostFaults: string[] = [];
  page.on('pageerror', (err) => problems.push(`uncaught error: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    // "Failed to load resource" names no URL in its text; the location does.
    const at = msg.location().url;
    problems.push(`console error: ${msg.text()}${at ? ` (${at})` : ''}`);
  });
  page.on('response', (res) => {
    if (res.status() >= 500 && new URL(res.url()).host === host) hostFaults.push(`HTTP ${res.status()} ${res.url()}`);
  });
  page.on('requestfailed', (req) => {
    const reason = req.failure()?.errorText ?? 'failed';
    // The page itself aborts requests it no longer wants; that is not the host failing.
    if (reason !== 'net::ERR_ABORTED' && new URL(req.url()).host === host) hostFaults.push(`${reason} ${req.url()}`);
  });
  const unless = async (problem: string, check: Promise<unknown>) => {
    try {
      await check;
    } catch {
      problems.push(problem);
    }
  };

  try {
    const status = (await page.goto(url))?.status() ?? 0;
    if (status >= 400) problems.push(`the page returned HTTP ${status}`);
  } catch (err) {
    problems.push(`the page did not load: ${(err as Error).message.split('\n')[0]}`);
  }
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
  return { problems, hostFaults };
}

for (const spec of SMOKE_ROUTE_SPECS) {
  test(`${spec.route} boots clean`, async ({ context, baseURL }) => {
    await context.route(ANALYTICS_HOSTS, (route) => route.fulfill({ status: 204, body: '' }));

    let result = await visit(context, baseURL ?? '', spec);
    // GitHub Pages now and then answers one script or font with a 503 (three nights in four,
    // December 2026). Look again, once, only when our host failed a request: a page that breaks on
    // files it did receive is never retried, so a crash on every other load still fails.
    if (result.problems.length > 0 && result.hostFaults.length > 0) {
      console.log(`${spec.route}: retrying after ${result.hostFaults.join(', ')}`);
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
      result = await visit(context, baseURL ?? '', spec);
    }

    for (const problem of result.problems) {
      test.info().annotations.push({ type: PROBLEM_ANNOTATION, description: problem });
    }
    expect(result.problems, `${spec.route} should boot with no problems`).toEqual([]);
  });
}
