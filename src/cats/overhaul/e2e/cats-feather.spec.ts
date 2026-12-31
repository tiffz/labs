import { test, expect } from '../../../../e2e/labsTest';

// A tester's goal to play with the feather filled up while they did nothing.
test('the cat leaves a still feather alone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/cats/overhaul/?overlay=0');
  await page.evaluate(() => {
    const w = window as unknown as { leaps: number };
    w.leaps = 0;
    document.addEventListener('cat-pounce-complete', () => w.leaps++);
  });
  const leaps = () => page.evaluate(() => (window as unknown as { leaps: number }).leaps);
  const { x, y, width, height } = (await page.getByTestId('cat').boundingBox())!;
  await page.locator('.wand-button').click();
  for (let taps = 0; taps < 24; taps++) {
    await page.mouse.move(x + width / 2 + (taps % 2 ? 60 : -60), y + height / 2);
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(150);
  }
  // The last touch may still earn one leap.
  await page.waitForTimeout(4000);
  const before = await leaps();
  expect(before).toBeGreaterThan(0);
  await page.waitForTimeout(8000);
  expect(await leaps()).toBe(before);
});
