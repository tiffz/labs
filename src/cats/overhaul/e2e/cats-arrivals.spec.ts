import { test, expect } from '../../../../e2e/labsTest';
import { newGame } from '../game/newGame';
import { newStory } from '../story/progress';

const THINGS = ['Slow Feeder', 'Treat Dispenser', 'Cardboard Box', 'Heated Bed', 'Catnip Garden', 'Cat Tree', 'Window Perch', 'Ceramic Bowl', 'Heated Bed'];

for (const [width, height] of [
  [1440, 900],
  [390, 844],
  [844, 390],
])
  // Three blind testers stopped at minute 6: they bought things, and the room in front of them never changed.
  test(`?try=all: you see everything you buy arrive at ${width} x ${height}`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height });
    await page.addInitScript(
      (save) => localStorage.setItem('cats:save:things+rules+ending:v1', save),
      JSON.stringify({
        ...newGame(),
        treats: 1e6,
        jobLevels: { box_factory: 9 },
        thingQuantities: { ceramic_bowl: 1 },
        story: { ...newStory(), pets: 100, told: ['cat', 'allowed', 'purr'] },
      })
    );
    await page.goto('/cats/overhaul/?try=all&overlay=0');
    await expect(page.locator('.owned-item')).toHaveCount(1);
    for (const name of THINGS) {
      await page.evaluate(() => document.querySelectorAll('[data-furniture]').forEach((el) => el.setAttribute('data-old', '')));
      await page.getByRole('button', { name: new RegExp(`^${name}`) }).click();
      // Sideways, the note about a thing lies over the room, but only while a mouse rests on the card.
      if (width === 844) await page.mouse.move(5, 5);
      /** How much of it is in the picture, with no button or cat over it. */
      const seen = () =>
        page.evaluate(() => {
          const el = document.querySelector('[data-furniture]:not([data-old])');
          if (!el) return 0;
          const { left, top, width: wide, height: high } = el.getBoundingClientRect();
          let shown = 0;
          for (let i = 0; i < 100; i++) {
            const over = document.elementFromPoint(left + (((i % 10) + 0.5) / 10) * wide, top + ((Math.floor(i / 10) + 0.5) / 10) * high);
            if (over?.closest('.world-viewport') && !over.closest('button:not(.owned-item-button), [data-testid="cat"]')) shown++;
          }
          return shown / 100;
        });
      await expect.poll(seen, { message: name, timeout: 1500, intervals: [100] }).toBeGreaterThan(0.75);
      // The view goes back to the cat.
      await page.waitForTimeout(2500);
    }
  });
