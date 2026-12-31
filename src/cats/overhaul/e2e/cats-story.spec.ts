import { test, expect } from '../../../../e2e/labsTest';
import type { Page } from '@playwright/test';
import { newGame } from '../game/newGame';
import type { GameState } from '../game/types';
import { REVIEWS_BEFORE_LAST } from '../story/goals';
import { newStory } from '../story/progress';

const SAVE = 'cats:save:v1';

const told = ['cat', 'allowed', 'purr', 'lean', 'hired'];
const inProgress: GameState = {
  ...newGame(),
  jobLevels: { box_factory: 4 },
  thingQuantities: { ceramic_bowl: 1, cardboard_box: 1 },
  catHas: ['waited'],
  story: { ...newStory(), pets: 100, told },
};

/** Puts a save in place before the first load only, so reloads keep what the game saved. */
const seed = (page: Page, changes: Partial<GameState> = {}) =>
  page.addInitScript(
    ([key, save]) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem(key, save);
    },
    [SAVE, JSON.stringify({ ...inProgress, ...changes })] as const
  );

test.describe('Story and saving', () => {
  test('petting pays for an interview, and a refresh keeps the answer', async ({
    page,
  }) => {
    await page.goto('/cats/overhaul/?overlay=0');
    const cat = page.getByTestId('cat');
    await expect(cat).toBeVisible();
    await expect(page.getByText('you have a cat.')).toBeVisible();
    const interview = page.getByRole('button', { name: /^Interview/ });
    await expect(interview).toHaveAttribute('aria-disabled', 'true');

    // The cat hops when you are quick, so some clicks miss.
    const box = (await cat.boundingBox())!;
    await expect(async () => {
      for (let i = 0; i < 10; i++)
        await page.mouse.click(
          box.x + box.width / 2,
          box.y + box.height * 0.68
        );
      await expect(interview).toHaveAttribute('aria-disabled', 'false', {
        timeout: 100,
      });
    }).toPass({ timeout: 20_000 });
    await interview.click();
    await expect(page.locator('.job-reason')).toBeVisible();

    await page.reload();
    await expect(page.locator('.job-reason')).toBeVisible();
  });

  test('the cat reviews you on a phone, and you pick a goal', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seed(page);
    await page.goto('/cats/overhaul/?overlay=0');
    // Things you bought are in the room.
    await expect(
      page.locator('[data-furniture="ceramic_bowl"]')
    ).toBeAttached();
    await expect(
      page.locator('[data-furniture="cardboard_box"]')
    ).toBeAttached();

    await page
      .getByRole('button', { name: 'Ask the cat for a review' })
      .click();
    await expect(
      page.getByRole('listitem').filter({ hasText: '(chosen)' })
    ).toHaveText('Meets expectations (chosen)');
    await expect(page.getByText('(some hair)')).toBeInViewport({ ratio: 1 });
    await page.getByRole('button', { name: /^Pet the cat 100 times/ }).click();
    await expect(page.getByText('0 / 100')).toBeVisible();
    await expect(page.getByText('meets.', { exact: true })).toBeVisible();
  });

  test('the last form is yours to fill in, and then nothing is left to ask', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seed(page, {
      story: {
        ...inProgress.story,
        reviews: REVIEWS_BEFORE_LAST,
        goal: { kind: 'treats', from: 0, count: 1e7, reward: 9, done: true },
      },
    });
    await page.goto('/cats/overhaul/?overlay=0');
    await page.getByRole('button', { name: 'Ask the cat for a review' }).click();
    // The button shrank to "And", so the next tap in the same place missed it.
    const widths = new Set<number>();
    for (const name of ['Fill in line 1', 'And', 'And', 'Sit down']) {
      widths.add((await page.getByRole('button', { name, exact: true }).boundingBox())!.width);
      await page.getByRole('button', { name, exact: true }).click();
      if (name === 'Fill in line 1') await expect(page.getByText('comes home.')).toBeInViewport();
      await page.waitForTimeout(600);
    }
    expect(widths.size).toBe(1);
    await expect(page.locator('.review-done')).toHaveText('Meets expectations');
    await expect(page.locator('button.review-done, .review-done button')).toHaveCount(0);
    await expect(page.getByText('all of it, since day one.')).toBeVisible();
  });

  test('?try=ending: the counters fade, petting works, and only "Get up" ends it', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/cats/overhaul/?try=ending&from=last-form&overlay=0');
    const press = async (name: string) => {
      await page.getByRole('button', { name, exact: true }).click();
      await page.waitForTimeout(300);
    };
    for (const name of ['Fill in line 1', 'And', 'And']) await press(name);
    const form = page.locator('.review-sheet');
    const { x, y } = (await form.boundingBox())!;
    const steady = page.locator('.currency-chip, .merits-button, .control-button:visible, .side-panel-fixed');
    const places = () => steady.evaluateAll((all) => all.map((el) => JSON.stringify(el.getBoundingClientRect())));
    const before = await places();
    const wand = (await page.locator('.wand-button').boundingBox())!;
    await press('Sit down');
    const counters = page.locator('.currency-display');
    await expect(counters).toBeHidden({ timeout: 5000 });
    await expect(page.locator('.merits-button')).toBeHidden();
    // The form stays, with nothing on it to press.
    expect(await form.boundingBox()).toMatchObject({ x, y });
    await expect(form.getByRole('button')).toHaveCount(0);
    await expect(page.getByText('the cat is still here.')).toBeVisible({ timeout: 15_000 });
    /** By place: the tail never holds still, and Playwright would wait for it. */
    const pet = async () => {
      const cat = (await page.getByTestId('cat-body').boundingBox())!;
      await page.mouse.click(cat.x + cat.width * 0.45, cat.y + cat.height * 0.8);
    };
    const shop = page.locator('.job-section');
    await page.mouse.click(wand.x + wand.width / 2, wand.y + wand.height / 2);
    await page.mouse.click(200, 600);
    await pet();
    await expect(page.locator('.heart:not(.is-slow)').first()).toBeVisible();
    await expect(page.locator('.eye-sleeping')).not.toHaveClass(/hidden/, { timeout: 15_000 });
    await expect(counters).toBeHidden();
    await expect(page.locator('.heart')).toHaveCount(0);
    await pet();
    await expect(page.locator('.heart').first()).toBeVisible();
    await expect(page.locator('.eye-sleeping')).toHaveClass(/hidden/);
    await page.setViewportSize({ width: 844, height: 390 });
    const getUp = page.getByRole('button', { name: 'Get up' });
    await expect(getUp).toBeInViewport({ ratio: 1 });
    await page.setViewportSize({ width: 390, height: 844 });
    await getUp.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('the cat is still here.')).toHaveCount(0);
    await expect(shop).toBeVisible();
    await expect(counters).toBeVisible();
    await expect(page.locator('.sitting-down')).toHaveCount(0);
    await expect(page.locator('.wand-click-area')).toHaveCount(0);
    // Off the buttons, which grow under the mouse.
    await page.mouse.move(5, 200);
    await expect.poll(places).toEqual(before);
    expect(await page.evaluate(() => localStorage.getItem('cats:save:v1'))).toBeNull();
    await page.reload();
    await expect(page.locator('.review-done')).toHaveText('Meets expectations');
    await expect(form).toHaveCount(0);
  });

  for (const [width, height] of [[390, 844], [844, 390], [1440, 900]])
    test(`?try=ending: a double click on "Get up" buys nothing at ${width} x ${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/cats/overhaul/?try=ending&from=last-form&overlay=0');
      const press = (name: string) => page.getByRole('button', { name, exact: true }).click();
      const things = () =>
        page.evaluate(() => JSON.parse(sessionStorage.getItem('cats:save:ending:last-form')!).thingQuantities);
      for (const name of ['Fill in line 1', 'And', 'And', 'Sit down']) await press(name);
      const before = await things();
      const getUp = page.getByRole('button', { name: 'Get up' });
      await expect(getUp).toBeVisible({ timeout: 20_000 });
      const box = (await getUp.boundingBox())!;
      const at = [box.x + box.width / 2, box.y + box.height / 2] as const;
      await page.mouse.click(...at, { clickCount: 2 });
      await expect(page.getByText('the shop stays open.')).toBeVisible();
      const button = () =>
        page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('button')?.textContent, at);
      for (let i = 0; i < 6; i++) {
        expect(await button()).toBeUndefined();
        await page.mouse.click(...at);
        await page.waitForTimeout(300);
      }
      await expect(page.locator('.review-sheet')).toHaveCount(0);
      expect(await things()).toEqual(before);
      // The shop stays put when the line goes.
      const card = page.locator('.thing-card').first();
      await page.mouse.move(5, 200);
      await page.waitForTimeout(400);
      const place = await card.boundingBox();
      await expect(page.getByText('the shop stays open.')).toHaveCount(0, { timeout: 12_000 });
      expect(await card.boundingBox()).toEqual(place);
      // The finished form opens again, and so does the scene.
      await press('Meets expectations');
      await press('Sit down');
      await expect(page.locator('.sitting-down')).toBeFocused();
    });

  test('?try=ending: your answers on the last form line up with the others', async ({ page }) => {
    await page.goto('/cats/overhaul/?try=ending&from=last-form&overlay=0');
    await page.getByRole('button', { name: 'Fill in line 1' }).click();
    const left = (text: string) =>
      page.getByText(text).evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return Math.round(range.getBoundingClientRect().left);
      });
    expect(await left('comes home.')).toBe(await left('Own every treat on Earth. Done.'));
  });

  test('a phone on its side can still work and shop', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await seed(page);
    await page.goto('/cats/overhaul/?overlay=0');
    await expect(
      page.getByRole('button', { name: /^Get promoted/ })
    ).toBeInViewport({
      ratio: 1,
    });
    const bowl = page.getByRole('button', { name: /^Ceramic Bowl/ });
    await bowl.scrollIntoViewIfNeeded();
    await expect(bowl).toBeInViewport({ ratio: 0.9 });
  });

  test('a run of quick clicks does not pick a goal for you', async ({
    page,
  }) => {
    await seed(page);
    await page.goto('/cats/overhaul/?overlay=0');
    const ask = page.getByRole('button', { name: 'Ask the cat for a review' });
    const { x, y, width, height } = (await ask.boundingBox())!;
    await page.mouse.move(x + width / 2, y + height / 2);
    // One long burst, as fast fingers send it.
    for (let count = 1; count <= 12; count++) {
      await page.mouse.down({ clickCount: count });
      await page.mouse.up({ clickCount: count });
      await page.waitForTimeout(150);
    }
    await expect(
      page.getByRole('button', { name: /^Pet the cat 100 times/ })
    ).toBeVisible();
    await expect(page.getByRole('progressbar')).toHaveCount(0);
  });

  test('nor do two separate clicks, with motion turned off', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await seed(page);
    await page.goto('/cats/overhaul/?overlay=0');
    const ask = page.getByRole('button', { name: 'Ask the cat for a review' });
    const { x, y, width, height } = (await ask.boundingBox())!;
    // Some browsers count every tap as the first. The page does both clicks, so a slow machine cannot
    // turn the second into a real choice.
    await page.evaluate(
      async ({ x, y }) => {
        for (let i = 0; i < 2; i++) {
          (document.elementFromPoint(x, y) as HTMLElement).click();
          await new Promise((done) => setTimeout(done, 150));
        }
      },
      { x: x + width / 2, y: y + height / 2 }
    );
    await page.getByRole('button', { name: /^Pet the cat 100 times/ }).click();
  });

  test('a phone shows the whole of a long job title', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await seed(page, { jobLevels: { librarian: 5 }, unlockedJobs: ['box_factory', 'librarian'] });
    await page.goto('/cats/overhaul/?overlay=0');
    const title = page.getByRole('heading', { name: 'Director of Dewey Decimal Disturbance' });
    expect(await title.evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)).toBe(true);
    const card = (await page.locator('.job-card').boundingBox())!;
    expect((await page.locator('.job-card-text').boundingBox())!.height).toBeLessThanOrEqual(card.height);
  });

  test('petting with a pointer draws no box around the cat', async ({
    page,
  }) => {
    await page.goto('/cats/overhaul/?overlay=0');
    const cat = page.getByTestId('cat');
    const { x, y, width, height } = (await cat.boundingBox())!;
    await page.mouse.click(x + width / 2, y + height * 0.68);
    const body = page.getByTestId('cat-body');
    await expect(body).toBeFocused();
    await expect(body).toHaveCSS('outline-style', 'none');
  });

  test('a phone fits the whole love and treats card', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/cats/overhaul/?overlay=0');
    for (const chip of await page.locator('.currency-chip').all()) {
      await chip.hover();
      await expect(page.locator('.currency-tooltip-content')).toBeInViewport({
        ratio: 1,
      });
      await page.mouse.move(195, 600);
      await expect(page.locator('.currency-tooltip-content')).toHaveCount(0);
    }
  });

  test('you can pet the cat from the keyboard', async ({ page }) => {
    await page.goto('/cats/overhaul/?overlay=0');
    await page.getByRole('button', { name: 'Pet the cat' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('soft.', { exact: true })).toBeVisible();
  });

  test('starting over does not bring the old game back', async ({ page }) => {
    await seed(page, { story: { ...inProgress.story, reviews: 1 } });
    await page.goto('/cats/overhaul/?overlay=0');
    await page.getByRole('button', { name: /^Merits/ }).click();
    // A slow reload, so income has time to land and save the old game.
    await page.route('**/cats/overhaul/?overlay=0', async (route) => {
      await new Promise((done) => setTimeout(done, 1500));
      await route.fallback();
    });
    page.on('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: 'Start over' }).click();
    await expect(page.getByText('you have a cat.')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Merits/ })).toHaveCount(0);
  });
});
