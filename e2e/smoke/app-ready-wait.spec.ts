import { test, expect } from '../labsTest';

/**
 * `page.goto` in every Labs spec returns once the app has drawn something (e2e/helpers/appReady.ts).
 * Words draws nothing until its dictionary loads, so holding that back shows whether goto waits.
 * The check reads the page once, with no retry: a retrying one would pass either way.
 */
test('goto waits for an app that loads its code late', async ({ page }) => {
  await page.route(/cmu-pronouncing-dictionary/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    await route.fallback();
  });
  const drawn = () => page.evaluate(() => document.getElementById('root')!.childElementCount);

  await page.goto('/words/');
  expect(await drawn()).toBeGreaterThan(0);

  await page.reload();
  expect(await drawn()).toBeGreaterThan(0);
});
