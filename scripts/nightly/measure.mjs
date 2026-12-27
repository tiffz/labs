/* global window -- the probes run in the page */
/**
 * How long each app takes to show its content on a slow phone, what it downloads, and whether it
 * jumps or throws on the way. Works on the live site or on a build of it.
 *
 * A single load is only good enough to rank apps. Judge a change on five: they vary by about 2%.
 */
import { chromium } from '@playwright/test';
import { worstBurst } from '../page-load-report.mjs';

/** Slow 4G and a processor a quarter as fast as this one: Lighthouse's phone. */
const SLOW_PHONE = {
  offline: false,
  latency: 150,
  downloadThroughput: 1.6e6 / 8,
  uploadThroughput: 750e3 / 8,
};
const SLOWER_CPU = 4;
const SETTLE_MS = 1500;
/** Four at once rank 25 pages in a minute. To judge a change use three: four widen the ranges. */
const PARALLEL = { ranking: 4, judging: 3 };

async function load(browser, url) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    // A measurement is not a visitor.
    await context.route(/google-analytics|googletagmanager/, (r) => r.abort());
    const page = await context.newPage();
    await page.addInitScript(() => {
      // The cookie question paints early and would pass for the app's own content.
      localStorage.setItem('labs_analytics_consent', 'declined');
      window.__nightly = { paint: 0, shifts: [] };
      const name = (node) => {
        const element = node?.nodeType === 1 ? node : node?.parentElement;
        return element
          ? `${element.tagName.toLowerCase()}.${element.classList?.[0] ?? ''}`
          : '?';
      };
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          window.__nightly.paint = entry.startTime;
          window.__nightly.painted = name(entry.element);
        }
      }).observe({ type: 'largest-contentful-paint', buffered: true });
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries())
          window.__nightly.shifts.push({
            time: entry.startTime,
            value: entry.value,
            moved: name(entry.sources?.[0]?.node),
          });
      }).observe({ type: 'layout-shift', buffered: true });
    });
    const errors = [];
    page.on('pageerror', (error) => errors.push(String(error).slice(0, 160)));
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    let bytes = 0;
    cdp.on(
      'Network.loadingFinished',
      (event) => (bytes += event.encodedDataLength)
    );
    await cdp.send('Network.emulateNetworkConditions', SLOW_PHONE);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOWER_CPU });
    await page.goto(url, { waitUntil: 'load', timeout: 90_000 });
    await page
      .waitForLoadState('networkidle', { timeout: 20_000 })
      .catch(() => {});
    await page.waitForTimeout(SETTLE_MS);
    const { paint, painted, shifts } = await page.evaluate(
      () => window.__nightly
    );
    const [biggest] = [...shifts].sort((a, b) => b.value - a.value);
    return {
      paint: Math.round(paint),
      painted,
      shift: Number(worstBurst(shifts).toFixed(3)),
      moved: biggest?.moved,
      kb: Math.round(bytes / 1024),
      errors,
    };
  } finally {
    await context.close();
  }
}

const middle = (numbers) =>
  [...numbers].sort((a, b) => a - b)[Math.floor(numbers.length / 2)];

/** Several loads as one row. Ranges are kept: a change counts only when they do not overlap. */
export function summarize(loads) {
  const spread = (key) => {
    const values = loads.map((one) => one[key]);
    return [Math.min(...values), middle(values), Math.max(...values)];
  };
  return {
    loads: loads.length,
    paint: spread('paint'),
    painted: loads[0].painted,
    shift: spread('shift'),
    moved: loads.map((one) => one.moved).find(Boolean),
    kb: spread('kb'),
    errors: [...new Set(loads.flatMap((one) => one.errors))],
  };
}

/**
 * @param {string} origin
 * @param {Record<string, number>} plan  page -> how many loads
 * @returns {Promise<Record<string, ReturnType<typeof summarize> | { failed: string }>>}
 */
export async function measure(origin, plan) {
  const browser = await chromium.launch();
  const routes = Object.keys(plan);
  const results = Object.fromEntries(routes.map((route) => [route, []]));
  const most = Math.max(...Object.values(plan));
  // Round by round, so a slow minute on this machine does not land on one page.
  const queue = Array.from({ length: most }, (_, round) =>
    routes.filter((route) => round < plan[route])
  ).flat();
  const failed = {};
  const work = async () => {
    while (queue.length > 0) {
      const route = queue.shift();
      try {
        results[route].push(await load(browser, origin + route));
      } catch (error) {
        failed[route] = String(error).split('\n')[0];
      }
    }
  };
  try {
    await Promise.all(
      Array.from(
        { length: most > 1 ? PARALLEL.judging : PARALLEL.ranking },
        work
      )
    );
  } finally {
    await browser.close();
  }
  return Object.fromEntries(
    routes.map((route) => [
      route,
      failed[route] ? { failed: failed[route] } : summarize(results[route]),
    ])
  );
}
