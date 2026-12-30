import type { Page } from '@playwright/test';
import { test, expect } from '../labsTest';
import { runHorizontalScrollHeuristicInBrowser } from '../helpers/horizontalScrollHeuristic';
import { expectBarInBudget, expectFitsAcross, PHONE_BARS } from '../helpers/phoneBar';
import { runPolishHeuristicInBrowser } from '../helpers/polishHeuristic';

async function openOnPhone(page: Page, width = 390) {
  await page.setViewportSize({ width, height: 844 });
  await page.goto('/words/');
  await expect(
    page.locator('.words-vex-score .vf-stavenote').first()
  ).toBeVisible({
    timeout: 30_000,
  });
}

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
        (await page.getByRole('button', { name, exact: true }).boundingBox())!
          .y;
      expect(
        Math.abs((await top('Play')) - (await top('Sound settings')))
      ).toBeLessThan(4);
    });
  }

  // The score shrinks to fit a phone, but its box kept the full size and scrolled into blank space.
  test('390px: a score that fits does not scroll sideways, and one zoomed in does', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/words/');
    await expect(page.locator('.words-vex-score .vf-stavenote').first()).toBeVisible({
      timeout: 30_000,
    });
    const scrollsBy = () =>
      page
        .locator('.words-vex-score')
        .evaluateAll((boxes) => boxes.map((box) => box.scrollWidth - box.clientWidth));
    await expect.poll(scrollsBy).toEqual([0, 0]);

    const zoomIn = page.getByRole('button', { name: 'Zoom in' });
    for (let press = 0; press < 3; press += 1) await zoomIn.click();
    await expect.poll(async () => Math.min(...(await scrollsBy()))).toBeGreaterThan(0);
  });

  test('phone: the page follows the song, and Stop stays on screen', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/words/');
    await expect(page.locator('.words-vex-score .vf-stavenote').first()).toBeVisible({
      timeout: 30_000,
    });
    await page.getByRole('button', { name: 'Play', exact: true }).click();

    await expect
      .poll(() => page.evaluate(() => window.scrollY), { timeout: 15_000 })
      .toBeGreaterThan(200);
    await expect(
      page.getByRole('button', { name: 'Stop', exact: true })
    ).toBeInViewport();
    await expect(
      page.locator('.words-vex-score .vf-stavenote[fill="#ef4444"]')
    ).toBeInViewport();
  });

  test('phone: settings panels stay on screen, and a playing loop button fits', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/words/');
    await expect(page.locator('.words-vex-score .vf-stavenote').first()).toBeVisible({
      timeout: 30_000,
    });

    for (const name of [
      'Generation settings',
      'Sound settings',
      'Verse settings',
    ]) {
      if (name === 'Generation settings') {
        await page
          .getByRole('button', { name: 'More ways to randomize' })
          .click();
        await page.getByRole('menuitem', { name }).click();
      } else {
        await page.getByRole('button', { name, exact: true }).click();
      }
      const panel = page.locator('.words-dropdown-menu');
      await expect(panel, name).toBeInViewport({ ratio: 0.99 });
      await page.keyboard.press('Escape');
      await expect(panel).toHaveCount(0);
    }

    await page.getByRole('button', { name: 'Play Verse section loop' }).click();
    await expectFitsAcross(
      page.getByRole('button', { name: 'Pause Verse section loop' })
    );
  });

  for (const { width, height, ...budget } of PHONE_BARS) {
    test(`${width}x${height}: the bar that stays on screen is ${budget.rows} row(s), ${budget.tallest}px at most`, async ({
      page,
    }) => {
      await openOnPhone(page, width);
      await page.setViewportSize({ width, height });
      await expectBarInBudget(page.locator('.words-sticky-controls'), budget);
    });
  }

  test('360px: a locked section that plays keeps its name whole', async ({
    page,
  }) => {
    await openOnPhone(page, 360);
    const type = page.getByLabel('Section type').nth(1);
    const whole = (await type.boundingBox())!.width;
    await page
      .getByRole('button', { name: 'More for Chorus', exact: true })
      .click();
    await page.getByRole('menuitem', { name: 'Lock from randomizing' }).click();
    await page
      .getByRole('button', { name: 'Play Chorus section loop' })
      .click();
    await expectFitsAcross(
      page.getByRole('button', { name: 'Pause Chorus section loop' })
    );
    expect((await type.boundingBox())!.width).toBe(whole);
    await expectFitsAcross(
      page.getByRole('button', { name: 'More for Chorus', exact: true })
    );
  });

  test('phone: what the bar and the cards fold away is one tap further', async ({
    page,
  }) => {
    await openOnPhone(page);
    const button = (name: string) =>
      page.getByRole('button', { name, exact: true });
    const polish = async (what: string) =>
      expect
        .poll(() => page.evaluate(runPolishHeuristicInBrowser), {
          message: what,
        })
        .toEqual([]);

    await button('Tempo, 100 bpm').click();
    await polish('tempo picker');
    await page.getByRole('button', { name: 'Increase BPM' }).click();
    await expect(
      page.getByRole('button', { name: 'Random tempo' })
    ).toBeInViewport();
    await page.keyboard.press('Escape');
    await expect(button('Tempo, 101 bpm')).toBeVisible();

    await button('Key, C maj').click();
    await polish('key picker');
    await expect(
      page.getByRole('button', { name: 'Random key' })
    ).toBeInViewport();
    await page.keyboard.press('Escape');

    const more = async (name: string) => {
      await button('More for Verse').click();
      await page.getByRole('menuitem', { name, exact: true }).click();
    };
    await button('More for Verse').click();
    await polish('section menu');
    await expect(
      page.getByRole('menuitem', { name: 'Move up' })
    ).toBeDisabled();
    await expect(
      page.getByRole('menuitem', { name: 'Show in notation' })
    ).toBeInViewport();
    // The menu takes the focus, so the arrow keys work at once.
    await expect(
      page.getByRole('menuitem', { name: 'Randomize…' })
    ).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(
      page.getByRole('menuitem', { name: 'Lock from randomizing' })
    ).toBeFocused();
    await page.keyboard.press('Escape');

    const chorusScore = page.locator('.words-notation-section').nth(1);
    await expect(chorusScore).not.toBeInViewport();
    await button('More for Chorus').click();
    await page.getByRole('menuitem', { name: 'Show in notation' }).click();
    await expect(chorusScore).toBeInViewport();
    await page.evaluate(() => window.scrollTo(0, 0));

    // The bar cannot say which mode is set, so a row runs its mode.
    const song = page.locator('.words-song-strip');
    const before = await song.innerText();
    await expect(async () => {
      await button('More ways to randomize').click();
      await page.getByRole('menuitem', { name: 'Everything' }).click();
      expect(await song.innerText()).not.toBe(before);
    }).toPass();

    // A locked section says so without its menu open.
    await more('Lock from randomizing');
    await expect(button('Toggle lock for Verse')).toBeInViewport();
    await button('More for Verse').click();
    await expect(
      page.getByRole('menuitem', { name: 'Randomize…' })
    ).toBeDisabled();
    await page.keyboard.press('Escape');
    await button('Toggle lock for Verse').click();
    await expect(button('More for Verse')).toBeFocused();

    await more('Randomize…');
    await expect(
      page.getByRole('menu', { name: 'Randomization mode' })
    ).toBeInViewport();
    await page.keyboard.press('Escape');

    const types = () =>
      page
        .getByLabel('Section type')
        .evaluateAll((selects) =>
          selects.map((el) => (el as HTMLSelectElement).value)
        );
    const [first, second] = await types();
    await more('Move down');
    await expect.poll(types).toEqual([second, first]);
    await more('Delete section');
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Delete' })
      .click();
    await expect.poll(types).toEqual([second]);
    await page.getByRole('button', { name: /^More for / }).click();
    await expect(
      page.getByRole('menuitem', { name: 'Delete section' })
    ).toBeDisabled();
  });
});
