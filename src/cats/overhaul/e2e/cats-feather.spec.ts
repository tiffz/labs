import { test, expect } from '../../../../e2e/labsTest';

// A tester's goal to play with the feather filled up while they did nothing.
test('the cat leaves a still feather alone', async ({ page }) => {
  test.slow();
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
  // A tester's goal went from 6 to 17 while they worked in the shop with the feather out.
  for (let i = 0; i < 20; i++) {
    await page.mouse.move(i % 2 ? 60 : 330, 700);
    await page.waitForTimeout(600);
  }
  expect(await leaps()).toBe(before);
});

// Three of three testers had "got it." with the feather nowhere near the cat, and a fair wave got 4 leaps in 40.
test('a catch counts only when the cat reaches the feather', async ({ page }) => {
  test.slow();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/cats/overhaul/?overlay=0');
  await page.locator('.wand-button').click();
  /** Waves the feather for 12 seconds, from the page: moves sent from here are too slow on a busy machine. */
  const wave = (isHigh: boolean) =>
    page.evaluate(
      (isHigh) =>
        new Promise<{ leaps: number; gaps: number[] }>((done) => {
          const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
          const cat = () => box('[data-testid="cat-body"]');
          const lift = () => box('.cat-shadow-simple').bottom - cat().bottom;
          const { left, right, top, bottom } = cat();
          const floor = lift();
          const gaps: number[] = [];
          let leaps = 0;
          let isUp = false;
          const onCatch = () => {
            const feather = box('.wand-toy');
            gaps.push(Math.max(feather.left - cat().right, cat().left - feather.right, 0));
          };
          document.addEventListener('cat-pounce-complete', onCatch);
          const start = performance.now();
          const timer = setInterval(() => {
            const t = performance.now() - start;
            const was = isUp;
            isUp = lift() - floor > 12;
            if (isUp && !was) leaps++;
            const at = { clientX: (left + right) / 2 + 100 * Math.sin(t / 130), clientY: isHigh ? 90 : (top + bottom) / 2 };
            const under = document.elementFromPoint(at.clientX, at.clientY) ?? document.body;
            under.dispatchEvent(new MouseEvent('mousemove', { ...at, bubbles: true }));
            if (t < 12_000) return;
            clearInterval(timer);
            document.removeEventListener('cat-pounce-complete', onCatch);
            done({ leaps, gaps });
          }, 30);
        }),
      isHigh
    );
  const high = await wave(true);
  expect(high.leaps).toBeGreaterThan(0);
  expect(high.gaps).toEqual([]);
  const near = await wave(false);
  expect(near.gaps.length).toBeGreaterThan(1);
  expect(Math.max(...near.gaps)).toBeLessThan(40);
});
