import { reportFrameStall } from '../helpers/frameStall';
import { test, expect, type Page } from '../labsTest';

/**
 * `page.goto` in every Labs spec returns once the app has drawn something (e2e/helpers/appReady.ts).
 * This page draws well after its `load` event, as an app does when it waits for code it fetches late.
 * The check reads the page once, with no retry: a retrying one would pass either way.
 */
const LATE_APP = '/late-app/';
async function serveLateApp(page: Page): Promise<void> {
  await page.route(`**${LATE_APP}`, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<div id="root"></div><script>
        setTimeout(() => document.getElementById('root').append(document.createElement('p')), 1500);
      </script>`,
    })
  );
}

test('goto waits for an app that loads its code late', async ({ page }) => {
  await serveLateApp(page);
  const drawn = () =>
    page.evaluate(() => document.getElementById('root')!.childElementCount);

  await page.goto(LATE_APP);
  expect(await drawn()).toBeGreaterThan(0);

  await page.reload();
  expect(await drawn()).toBeGreaterThan(0);
});

/**
 * CI's browser can go many seconds without drawing a frame. The app still loads, so the wait must
 * not depend on frames: run 50595832201 reported an empty page that was fully drawn
 * (docs/ci-failures/browser-stops-drawing-frames.json).
 */
test('goto sees the app when the browser draws no frames', async ({ page }) => {
  await page.addInitScript(() => {
    window.requestAnimationFrame = () => 0;
  });
  // Late, so the app is not already there when the wait first looks.
  await serveLateApp(page);
  await page.goto(LATE_APP);
  expect(
    await page.evaluate(
      () => document.getElementById('root')!.childElementCount
    )
  ).toBeGreaterThan(0);
});

test('a page that stays empty is reported as empty', async ({ page }) => {
  test.setTimeout(40_000);
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() === 'script') await route.abort();
    else await route.fallback();
  });
  await expect(page.goto('/ui/')).rejects.toThrow('#root is empty');
});

/**
 * After a failure, labsTest asks the page for one frame (e2e/helpers/frameStall.ts). Each case here
 * is one it must tell apart, or the report blames the wrong thing.
 */
test.describe('the report after a failed test', () => {
  test.beforeEach(async ({ page }) => page.setContent('<p>ready</p>'));

  test('says nothing about a page that draws', async ({ page }) => {
    await expect(reportFrameStall(page)).resolves.toBeUndefined();
  });

  test('blames the browser when the page answers but draws nothing', async ({
    page,
  }) => {
    // A bound function prints as native code, as the browser's own does.
    await page.evaluate(() => {
      window.requestAnimationFrame = (() => 0).bind(null);
    });
    await expect(reportFrameStall(page)).rejects.toThrow('drew no frame');
  });

  test('says the main thread was busy, which may be the app, when the page does not answer', async ({
    page,
  }) => {
    void page
      .evaluate(() => {
        const end = Date.now() + 6_000;
        while (Date.now() < end);
      })
      .catch(() => {});
    await expect(reportFrameStall(page)).rejects.toThrow('did not answer');
  });

  test('says nothing when a test replaced requestAnimationFrame itself', async ({
    page,
  }) => {
    await page.evaluate(() => {
      window.requestAnimationFrame = () => 0;
    });
    await expect(reportFrameStall(page)).resolves.toBeUndefined();
  });
});
