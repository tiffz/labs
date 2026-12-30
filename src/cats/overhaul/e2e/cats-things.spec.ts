import { test, expect } from '../../../../e2e/labsTest';
import type { Page } from '@playwright/test';
import { buy } from '../game/items';
import { newGame } from '../game/newGame';
import type { GameState } from '../game/types';
import { newStory } from '../story/progress';

const sit = (page: Page, name: string) =>
  page.evaluate(
    (place) =>
      (
        window as unknown as { __CATS__: { sit: (name: string) => boolean } }
      ).__CATS__.sit(place),
    name
  );
const layer = (page: Page, selector: string) =>
  page.locator(selector).evaluate((el) => Number(getComputedStyle(el).zIndex));

async function start(page: Page, treats: number) {
  let game: GameState = {
    ...newGame(),
    treats: 1e6,
    jobLevels: { box_factory: 1 },
    story: { ...newStory(), pets: 100, told: ['cat', 'allowed', 'purr'] },
  };
  for (let seed = 1; seed <= 3; seed++) game = buy(game, 'cardboard_box', seed);
  await page.addInitScript(
    (save) => localStorage.setItem('cats:save:v1', save),
    JSON.stringify({ ...game, treats })
  );
  await page.goto('/cats/overhaul/?overlay=0');
  await expect(page.locator('.owned-item-button')).toHaveCount(3);
}

for (const [width, height] of [
  [1440, 900],
  [390, 844],
])
  test(`tap a box to swap it, take it back or sell it at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await start(page, 1000);
    // A phone shows part of the room, so ask the box and not the mouse.
    await page.locator('.owned-item-button').first().dispatchEvent('click');
    const card = page.getByRole('dialog');
    await expect(card).toBeInViewport({ ratio: 1 });

    // Watch the drawing: the button goes away when the cat gets in, and two boxes can share a label.
    // React numbers the colour fades afresh on every redraw, so leave their ids out.
    const box = page.locator('.owned-item').first();
    const drawing = () =>
      box.evaluate(
        (el) =>
          el.getAttribute('aria-label') +
          el.innerHTML.replace(/ id="[^"]*"|url\([^)]*\)/g, '')
      );
    const first = await drawing();
    const swap = card.getByRole('button', { name: /^Surprise swap/ });
    const before = await swap.boundingBox();
    // The card changes a moment before the room does, so wait for the room after each swap.
    await swap.click();
    await expect.poll(drawing).not.toBe(first);
    const second = await drawing();
    await swap.click();
    await expect.poll(drawing).not.toBe(second);
    expect(await swap.boundingBox()).toEqual(before);

    await card.getByRole('button', { name: 'Take the last one back' }).click();
    await expect.poll(drawing).toBe(second);
    await card.getByRole('button', { name: /^Sell it/ }).click();
    await expect(card).toHaveCount(0);
    await expect(page.locator('.owned-item')).toHaveCount(2);
    await expect(
      page.getByRole('button', { name: /^Cardboard Box ×2/ })
    ).toBeVisible();
  });

test('the cat sits in a box, behind its front, and you can still pet it', async ({
  page,
}) => {
  await start(page, 0);
  expect(await sit(page, 'in cardboard_box')).toBe(true);
  await expect(page.getByText('the cat gets in the box.')).toBeVisible();
  const cat = await layer(page, '.cat-container');
  expect(await layer(page, '[data-front="cardboard_box"]')).toBeGreaterThan(
    cat
  );
  const love = page.locator('.currency-chip').first();
  const before = await love.textContent();
  const { x, y, width, height } = (await page
    .getByTestId('cat')
    .boundingBox())!;
  await page.mouse.click(x + width * 0.45, y + height * 0.55);
  await expect(love).not.toHaveText(before!);
  // A tap on the box means the cat, while the cat is in it.
  const front = (await page
    .locator('[data-front="cardboard_box"]')
    .boundingBox())!;
  await page.mouse.click(front.x + front.width / 2, front.y + 6);
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // The wand gets it out.
  await page.locator('.wand-button').click();
  await expect(page.locator('[data-front]')).toHaveCount(0);
});
