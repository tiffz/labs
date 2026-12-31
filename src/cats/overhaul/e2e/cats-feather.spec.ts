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
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/cats/overhaul/?overlay=0');
  await page.locator('.wand-button').click();
  /**
   * Waves the feather until the cat has leapt, or caught it, for two minutes at most. From the page,
   * because moves sent from here are too slow on a busy machine. The wave is wide because the cat gets
   * excited per look at the feather, not per second: at 2 frames a second a wave of 100 px never made it
   * leap, and one leap can take 30 seconds. The near wave is narrower, to stay within its reach.
   */
  const wave = (isHigh: boolean) =>
    page.evaluate(
      (isHigh) =>
        new Promise<{ leaps: number; catches: number; untouched: number }>((done) => {
          const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
          const cat = () => box('[data-testid="cat-body"]');
          const lift = () => box('.cat-shadow-simple').bottom - cat().bottom;
          const { left, right, top, bottom } = cat();
          let floor = lift();
          let catches = 0;
          let untouched = 0;
          /** Whether the cat has been near the feather since the last catch. On a slow machine it can leap that high. */
          let hasTouched = false;
          const look = () => {
            const [feather, body] = [box('.wand-toy'), cat()];
            const aside = Math.max(feather.left - body.right, body.left - feather.right);
            const above = Math.max(feather.top - body.bottom, body.top - feather.bottom);
            hasTouched ||= Math.max(aside, above) < 40;
          };
          let leaps = 0;
          let isUp = false;
          let lastUp = -Infinity;
          const onCatch = () => {
            catches++;
            if (!hasTouched) untouched++;
            hasTouched = false;
          };
          document.addEventListener('cat-pounce-complete', onCatch);
          const start = performance.now();
          const timer = setInterval(() => {
            const t = performance.now() - start;
            const was = isUp;
            // The lowest yet, in case the cat was in the air when the wave began.
            floor = Math.min(floor, lift());
            isUp = lift() - floor > 12;
            if (isUp && !was) leaps++;
            if (isUp) lastUp = t;
            const at = { clientX: (left + right) / 2 + (isHigh ? 400 : 200) * Math.sin(t / 130), clientY: isHigh ? 90 : (top + bottom) / 2 };
            const under = document.elementFromPoint(at.clientX, at.clientY) ?? document.body;
            under.dispatchEvent(new MouseEvent('mousemove', { ...at, bubbles: true }));
            // On each frame, and after each move, because the game looks between frames too. Only from the
            // first wave on: until then the feather hangs beside the cat.
            window.addEventListener('world-tick', look);
            look();
            // A catch comes as the leap ends, so let the last one land.
            const isDone = (isHigh ? leaps : catches) > 0 && t - lastUp > 500;
            if (!isDone && t < 120_000) return;
            clearInterval(timer);
            window.removeEventListener('world-tick', look);
            document.removeEventListener('cat-pounce-complete', onCatch);
            done({ leaps, catches, untouched });
          }, 30);
        }),
      isHigh
    );
  const high = await wave(true);
  expect(high.leaps).toBeGreaterThan(0);
  expect(high.untouched).toBe(0);
  const near = await wave(false);
  expect(near.catches).toBeGreaterThan(0);
  expect(near.untouched).toBe(0);
});
