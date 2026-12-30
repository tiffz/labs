import { test, expect } from '../../../e2e/labsTest';
import type { Page } from '@playwright/test';

/** The address is the flag: `/cats/` is today's game, `/cats/overhaul/` is the shelved one. */
const SAVE = 'cats:save:v1';
/** Not a valid save on purpose: a game that reads, tidies or replaces it changes these bytes. */
const SOMEONES_GAME = '{"keep":"every byte"}';

const saved = (page: Page) =>
  page.evaluate((key) => localStorage.getItem(key), SAVE);

async function pet(page: Page) {
  const cat = page.getByTestId('cat');
  await expect(cat).toBeVisible();
  const box = (await cat.boundingBox())!;
  for (let i = 0; i < 5; i++)
    await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.68);
}

test.describe('Cat Clicker flag', () => {
  for (const address of [
    '/cats/',
    '/cats/?overhaul',
    '/cats/?overhaul=1&artlab',
    '/cats/#overhaul',
  ]) {
    test(`${address} opens the live game and leaves the overhaul's save alone`, async ({
      page,
    }) => {
      const overhaulFiles: string[] = [];
      page.on('request', (request) => {
        const { pathname } = new URL(request.url());
        if (/overhaul/i.test(pathname)) overhaulFiles.push(pathname);
      });
      await page.addInitScript(
        ([key, value]) => localStorage.setItem(key, value),
        [SAVE, SOMEONES_GAME] as const
      );
      await page.goto(address);
      await expect(page.locator('.tabbed-panel')).toBeVisible();
      await expect(page.locator('.story-panel')).toHaveCount(0);
      await pet(page);
      expect(await saved(page)).toBe(SOMEONES_GAME);
      expect(overhaulFiles).toEqual([]);
    });
  }

  test('/cats/overhaul/ opens the overhaul, and its game survives a visit to /cats/', async ({
    page,
  }) => {
    await page.goto('/cats/overhaul/');
    await expect(page.locator('.story-panel').first()).toBeVisible();
    await expect(page.locator('.tabbed-panel')).toHaveCount(0);
    await pet(page);
    await expect.poll(() => saved(page)).not.toBeNull();

    // Leaving the page writes the save once more, so read it from the live game's page.
    await page.goto('/cats/');
    await expect(page.locator('.tabbed-panel')).toBeVisible();
    const before = await saved(page);
    await pet(page);
    await page.reload();
    await expect(page.locator('.tabbed-panel')).toBeVisible();
    expect(await saved(page)).toBe(before);

    await page.goto('/cats/overhaul/');
    await expect(page.locator('.story-panel').first()).toBeVisible();
  });
});
