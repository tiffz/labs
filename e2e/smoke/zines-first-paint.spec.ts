import type { Page } from '@playwright/test';
import { expect, test } from '../labsTest';

type Watched = Window & { __firstSight?: { waitingFor: string[] } };

/** Notes which fonts are still on their way at the moment the app is first seen. */
async function watchFirstSight(page: Page) {
  await page.addInitScript(() => {
    // The dev server starts an app slowly, and a slow app is never covered. So time stands still here.
    performance.now = () => 0;
    const look = () => {
      const drawn = document.getElementById('root')?.textContent?.trim();
      if (drawn && !document.documentElement.classList.contains('labs-settling')) {
        (window as Watched).__firstSight = {
          waitingFor: [...document.fonts]
            .filter((font) => font.status === 'loading')
            .map((font) => font.family.replace(/"/g, '')),
        };
      } else requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
}

const firstSight = async (page: Page) => {
  const sight = await page.waitForFunction(() => (window as Watched).__firstSight, undefined, {
    timeout: 15_000,
  });
  return (await sight.jsonValue())!.waitingFor;
};

const delayFonts = (page: Page, ms: number) =>
  page.route(/\.woff2/, async (route) => {
    await new Promise((done) => setTimeout(done, ms));
    await route.fallback().catch(() => {});
  });

// Zine Studio drew its title in Brush Script, and swapped it for Caveat a quarter of a second later.
test('an app is first seen in its own fonts', async ({ page }) => {
  await watchFirstSight(page);
  await delayFonts(page, 200);
  await page.goto('/zines/');
  expect(await firstSight(page)).toEqual([]);
});

test('fonts that take too long do not hide the app', async ({ page }) => {
  await watchFirstSight(page);
  await delayFonts(page, 3_000);
  await page.goto('/zines/');
  expect(await firstSight(page)).toContain('Caveat');
});
