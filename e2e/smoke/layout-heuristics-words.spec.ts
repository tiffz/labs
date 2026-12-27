import { test, expect } from '../labsTest';
import { runHorizontalScrollHeuristicInBrowser } from '../helpers/horizontalScrollHeuristic';

test.describe('Words layout heuristics', () => {
  test('main has no horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/words/');
    await expect(page.locator('main#main')).toBeVisible({ timeout: 15_000 });

    const result = await page.evaluate(runHorizontalScrollHeuristicInBrowser, {
      rootSelector: 'main#main',
    });
    expect(result.ok, result.ok ? '' : JSON.stringify(result)).toBe(true);
  });

  test('narrow phone main has no horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/words/');
    await expect(page.locator('main#main')).toBeVisible({ timeout: 15_000 });

    const result = await page.evaluate(runHorizontalScrollHeuristicInBrowser, {
      rootSelector: 'main#main',
    });
    expect(result.ok, result.ok ? '' : JSON.stringify(result)).toBe(true);
  });

  // One measure can be wider than a phone, and the drawing clips whatever runs past its edge.
  for (const width of [360, 390]) {
    test(`${width}px: every note is inside its score, and Play shares a row with the tools`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto('/words/');
      await expect(page.locator('.words-vex-score .vf-stavenote').first()).toBeVisible({
        timeout: 30_000,
      });

      const cutOff = await page.evaluate(() =>
        [...document.querySelectorAll('.words-vex-score')].flatMap((box) => {
          const edge = box.getBoundingClientRect().right;
          return [...box.querySelectorAll('.vf-stavenote, svg text')]
            .filter((mark) => mark.getBoundingClientRect().right > edge)
            .map((mark) => mark.textContent || 'note');
        })
      );
      expect(cutOff).toEqual([]);

      const top = async (name: string) =>
        (await page.getByRole('button', { name, exact: true }).boundingBox())!.y;
      expect(Math.abs((await top('play')) - (await top('Sound settings')))).toBeLessThan(4);
    });
  }

  test('phone: the page follows the song, and Stop stays on screen', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/words/');
    await expect(page.locator('.words-vex-score .vf-stavenote').first()).toBeVisible({
      timeout: 30_000,
    });
    await page.getByRole('button', { name: 'play', exact: true }).click();

    await expect
      .poll(() => page.evaluate(() => window.scrollY), { timeout: 15_000 })
      .toBeGreaterThan(200);
    await expect(page.getByRole('button', { name: 'stop', exact: true })).toBeInViewport();
    await expect(page.locator('.words-vex-score .vf-stavenote[fill="#ef4444"]')).toBeInViewport();
  });
});
