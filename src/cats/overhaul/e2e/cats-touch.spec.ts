import { test, expect } from '../../../../e2e/labsTest';
import type { Page } from '@playwright/test';

const open = async (page: Page, width: number, height: number) => {
  await page.setViewportSize({ width, height });
  await page.goto('/cats/overhaul/?overlay=0');
  // The first touch wakes the cat.
  const { x, y, width: wide, height: high } = (await page.getByTestId('cat').boundingBox())!;
  await page.mouse.click(x + wide / 2, y + high * 0.75);
  await page.waitForTimeout(1000);
};

/** Fast taps at one spot, a little off the middle of the target each time, as a thumb does. */
const tap = async (page: Page, target: string, offsets: number[][]) => {
  const { x, y, width, height } = await page
    .locator(target)
    .evaluate((part) => part.getBoundingClientRect().toJSON() as DOMRect);
  for (const [dx, dy] of offsets) {
    await page.mouse.click(x + width / 2 + dx, y + height / 2 + dy);
    await page.waitForTimeout(80);
  }
};
const counted = (page: Page) =>
  page.evaluate(() => {
    const { noseClicks, cheekPets } = (JSON.parse(localStorage.getItem('cats:save:v1') ?? '{}').specialActions ?? {}) as Record<string, number>;
    return { noseClicks, cheekPets };
  });

const NOSE = '[data-testid="cat"] path[d="M 97 90 L 103 90 L 100 94 Z"]';
const NEAR = [[0, 0], [13, 0], [-13, 0], [8, 6], [-8, 6], [21, 2], [-21, 2], [2, 2], [0, 7], [5, 3]];

// Three testers had a goal to touch the nose. Taps up to 13 px off did nothing, and fast ones made the cat hop away.
for (const [width, height] of [
  [360, 740],
  [390, 844],
  [1440, 900],
])
  test(`twenty fast taps on or near the nose all count at ${width}px`, async ({ page }) => {
    await open(page, width, height);
    await tap(page, NOSE, [...NEAR, ...NEAR]);
    await expect.poll(() => counted(page)).toEqual({ noseClicks: 20, cheekPets: 0 });
  });

test('the nose leaves the cheeks alone on a small phone', async ({ page }) => {
  await open(page, 360, 740);
  for (const cheek of ['#cheeks circle:first-child', '#cheeks circle:last-child']) {
    await tap(page, `[data-testid="cat"] ${cheek}`, [[0, 0], [0, 4], [0, 0], [0, 4]]);
    await page.waitForTimeout(1500);
  }
  await expect.poll(() => counted(page)).toEqual({ noseClicks: 0, cheekPets: 8 });
});

// Six quick taps of an arrow key did not move the cat.
test('one quick tap of an arrow key takes a step you can see', async ({ page }) => {
  await open(page, 1440, 900);
  await page.locator('.run-button').click();
  await expect(page.getByText('Arrow keys walk. Space jumps.')).toBeVisible();
  // The room slides after the cat, so measure in the room.
  const place = () =>
    page.evaluate(
      () =>
        document.querySelector('[data-testid="cat"]')!.getBoundingClientRect().left -
        document.querySelector('.world-content')!.getBoundingClientRect().left
    );
  await page.waitForTimeout(1000);
  const before = await place();
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(800);
  expect((await place()) - before).toBeGreaterThan(15);
});

for (const isPhone of [true, false])
  test(isPhone ? 'a phone never hears about arrow keys' : 'a narrow window with a mouse still can', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: isPhone, hasTouch: isPhone });
    const page = await context.newPage();
    await page.goto('/cats/overhaul/?overlay=0');
    await expect(page.locator('.wand-button')).toBeVisible();
    await expect(page.locator('.run-button')).toBeVisible({ visible: !isPhone });
    await context.close();
  });
