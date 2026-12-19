import { defineConfig } from '@playwright/test';

/**
 * Live-site check: loads every smoke route on the DEPLOYED site, not a local server.
 *
 * Run by `.github/workflows/live-site.yml` nightly and after each deploy. Locally:
 *
 *   npx playwright test -c playwright.live.config.ts
 *   LABS_LIVE_BASE_URL=http://127.0.0.1:4173 npx playwright test -c playwright.live.config.ts
 *
 * A separate config because the main one starts a dev server and blocks every external host
 * (`e2e/labsTest.ts`); reaching the real host is this check's whole point.
 *
 * No test retries (docs/FLAKY_TESTS.md): a retry would also pass a page that crashes on every other
 * load. The spec instead loads a route a second time only when our own host failed a request on the
 * first (a network error or a 5xx), which is the CDN failing rather than the site. The workflow closes its issue after two green runs in a
 * row, so one bad night does not flap it.
 */
const LIVE_BASE_URL = process.env.LABS_LIVE_BASE_URL?.trim() || 'https://labs.tiffzhang.com';

export default defineConfig({
  testDir: 'e2e/live',
  testMatch: '**/*.live.ts',
  outputDir: 'test-results/live',
  // Room for two visits to one route.
  timeout: 120_000,
  retries: 0,
  workers: process.env.CI ? 4 : 2,
  reporter: [['list'], ['json', { outputFile: 'test-results/live-report.json' }]],
  use: {
    baseURL: LIVE_BASE_URL,
    headless: true,
    viewport: { width: 1440, height: 900 },
    screenshot: 'only-on-failure',
    trace: process.env.CI ? 'retain-on-failure' : 'off',
    launchOptions: { args: ['--disable-audio-output'] },
  },
});
