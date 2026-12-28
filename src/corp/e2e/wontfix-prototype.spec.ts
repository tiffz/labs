import type { Page } from '@playwright/test';
import { expect, test } from '../../../e2e/labsTest';
import { roomAt } from '../wontfix/floor';
import { type Dir, newGame, play } from '../wontfix/game';
import { createTestPlayer } from '../wontfix/testPlayer';

const SEED = 7920;
const KEY: Record<Dir, string> = {
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
};

/** The same seed plays the same way here and in the browser, so the keys can be worked out first. */
function winningKeys(seed: number): string[] {
  const choose = createTestPlayer();
  const keys: string[] = [];
  let game = newGame(seed);
  while (game.phase === 'floor' && keys.length < 900) {
    const dir = choose(game);
    keys.push(KEY[dir]);
    game = play(game, dir);
  }
  if (game.phase !== 'lift')
    throw new Error(`Seed ${seed} no longer wins. Pick another.`);
  return keys;
}

/** Wanders until the energy runs out. */
function losingKeys(seed: number): string[] {
  const wander: Dir[] = ['left', 'left', 'down', 'left', 'up', 'right', 'down'];
  const keys: string[] = [];
  let game = newGame(seed);
  for (let i = 0; game.phase === 'floor' && i < 3000; i++) {
    const dir = wander[(i * 7 + Math.floor(i / 11)) % wander.length];
    keys.push(KEY[dir]);
    game = play(game, dir);
  }
  if (game.phase !== 'home')
    throw new Error(`Seed ${seed} no longer loses. Pick another.`);
  return keys;
}

/** Presses a few hundred keys as one action. CI replays this file with a second of lag on every action. */
const walk = (page: Page, keys: string[]) =>
  page.evaluate((all) => {
    for (const key of all)
      window.dispatchEvent(new KeyboardEvent('keydown', { key }));
  }, keys);

test.describe("Won't Fix prototype", () => {
  test('a whole floor can be won by keyboard, and the elevator opens a new one', async ({
    page,
  }) => {
    await page.goto(`/corp/?prototype&seed=${SEED}`);
    const log = page.locator('.wf-log');
    await expect(log).toContainText('Your project: make a button less blue');
    const keys = winningKeys(SEED);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(log).toContainText('Kevin owns this now.');
    await page.reload();
    await expect(log).toContainText('Your project: make a button less blue');
    await walk(page, keys);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Approved'
    );
    await expect(page.getByLabel('3 of 3 approvals')).toBeVisible();
    // The keys that walk also move between the cards, once you have stopped pressing them.
    const cards = page.locator('.wf-perk');
    await expect(cards.first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(cards.nth(1)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(log).toContainText('There has been a reorg.');
    await expect(page.getByLabel('0 of 3 approvals')).toBeVisible();
  });

  test('leftover presses never pick a card, and every card fits a small phone', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto(`/corp/?prototype&seed=${SEED}`);
    await expect(page.locator('.wf-log')).toContainText('Your project');
    // The walk and the impatient taps are one action, so a slow test cannot turn them into patient ones.
    await page.evaluate(async (all) => {
      for (const key of all)
        window.dispatchEvent(new KeyboardEvent('keydown', { key }));
      for (let i = 0; i < 8; i++) {
        await new Promise((done) => setTimeout(done, 200));
        const card = document.querySelector<HTMLElement>('.wf-perk');
        if (!card) throw new Error('A leftover tap picked a card.');
        card.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        card.click();
      }
    }, winningKeys(SEED));
    await expect(page.locator('.wf')).toHaveAttribute('data-phase', 'lift');
    const spills = await page
      .locator('.wf-perk')
      .evaluateAll((cards) =>
        cards.map((it) => it.scrollHeight - it.clientHeight)
      );
    expect(Math.max(...spills)).toBeLessThanOrEqual(0);
  });

  test('running out of energy ends the run, and you can start again', async ({
    page,
  }) => {
    await page.goto(`/corp/?prototype&seed=${SEED}`);
    const main = page.locator('.wf');
    await expect(main).toHaveAttribute('data-phase', 'floor');
    await walk(page, losingKeys(SEED));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'You went home'
    );
    await page.getByRole('button', { name: 'Come back Monday' }).click();
    await expect(page.locator('.wf-log')).toContainText(
      'Your project: make a button less blue'
    );
  });

  for (const [width, height] of [
    [390, 660],
    [375, 553],
    [740, 340],
    [1280, 720],
  ])
    test(`on a first visit the cookie banner covers no words at ${width} by ${height}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/corp/?prototype&labs_preview_cookie_banner=1');
      const banner = page.locator('#labs-cookie-consent-root');
      await expect(banner).toBeVisible();
      await expect(page.locator('.wf-kevin')).toBeVisible();
      const top = (await banner.boundingBox())!.y;
      const words = (await page.locator('.wf-kevin').boundingBox())!;
      expect(words.y + words.height).toBeLessThanOrEqual(top);
      expect(
        (await page.locator('.wf-stage').boundingBox())!.height
      ).toBeGreaterThan(100);
    });
});

test.describe("Won't Fix prototype on a touch screen", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('a tap on the first bug walks you into it', async ({ page }) => {
    await page.goto(`/corp/?prototype&seed=${SEED}`);
    await expect(page.locator('.wf-log')).toContainText(
      'Your project: make a button less blue'
    );
    const stage = (await page.locator('.wf-stage').boundingBox())!;
    // The room sits still in the middle of the view, at a whole number of pixels per sprite pixel.
    const { floor, player, problems } = newGame(SEED);
    const room = roomAt(floor, player)!;
    const tile = 16 * Math.floor(Math.min(stage.width, stage.height) / 176);
    await page.touchscreen.tap(
      stage.x +
        stage.width / 2 +
        (problems[0].pos.x - room.x - (room.w - 1) / 2) * tile,
      stage.y +
        stage.height / 2 +
        (problems[0].pos.y - room.y - (room.h - 1) / 2) * tile
    );
    await expect(page.locator('.wf-log')).toContainText('Kevin owns this now.');
  });
});
