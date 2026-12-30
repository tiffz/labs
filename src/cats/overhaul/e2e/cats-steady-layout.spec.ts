import { test, expect } from '../../../../e2e/labsTest';
import type { Page } from '@playwright/test';
import { newGame } from '../game/newGame';
import { newStory } from '../story/progress';

/** Everything that must hold still once it is on screen. */
const STEADY =
  '.job-card, .job-pay, .step-button, .job-icon-button, .merits-button, .thing-card, .section-title, .merit-upgrade-row, .merit-subtab, .review-goal, .review-goal-text, .currency-chip';

/** Notes where each part is, frame by frame, and records any that move after they arrive. */
const watch = (page: Page) =>
  page.evaluate((steady) => {
    const places = new Map<string, number[]>();
    const w = window as unknown as { moves: string[]; watched: string[] };
    w.moves = [];
    const tick = () => {
      const counts = new Map<string, number>();
      for (const el of document.querySelectorAll(steady)) {
        const kind = el.classList[0];
        const index = counts.get(kind) ?? 0;
        counts.set(kind, index + 1);
        const box = el.getBoundingClientRect();
        // A sheet slides in on purpose, so its parts are measured from its own corner.
        const sheet = el.closest('.review-sheet')?.getBoundingClientRect();
        const x = box.x - (sheet?.x ?? 0);
        const y = box.y - (sheet?.y ?? 0);
        const { width, height } = box;
        const name = `${kind} ${index}`;
        const now = [x, y, width, height];
        const before = places.get(name);
        if (before?.some((n, i) => Math.abs(n - now[i]) > 1))
          w.moves.push(`${name}: ${before.join()} to ${now.join()}`);
        places.set(name, now);
      }
      w.watched = [...places.keys()];
      requestAnimationFrame(tick);
    };
    tick();
  }, STEADY);

for (const [width, height] of [
  [1440, 900],
  [390, 844],
])
  // The owner found the panel "very jarring" when it shifted as the game changed.
  test(`nothing moves from the first interview to the cat's review at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const save = {
      ...newGame(),
      love: 9990,
      treats: 990,
      catHas: ['waited'],
      story: {
        ...newStory(),
        pets: 100,
        told: ['cat', 'allowed', 'purr', 'lean'],
      },
    };
    await page.addInitScript(
      (text) => localStorage.setItem('cats:save:v1', text),
      JSON.stringify(save)
    );
    await page.goto('/cats/overhaul/?overlay=0');
    const button = (name: string | RegExp) =>
      page.getByRole('button', { name });
    await expect(button(/Interview/)).toBeVisible();
    // Hover lifts a card on purpose, so press without a pointer.
    const press = async (name: string | RegExp) => {
      await expect(button(name)).toBeEnabled();
      await button(name).dispatchEvent('click');
    };
    await watch(page);

    for (let i = 0; i < 3; i++) await press(/^Interview/);
    await expect(page.getByText('Box Intern')).toBeVisible();
    await press(/^Get promoted \(/);
    await press(/^Cardboard Box/);
    await press(/^Ceramic Bowl/);
    await expect(button(/^Ceramic Bowl ×1/)).toBeVisible();
    await press(/^Get promoted \(/);
    await press(/^Get promoted \(/);
    await button('Ask the cat for a review').click();
    await button(/^Pet the cat 100/).click();
    // The shop's longest name, a second job, and a merit all change what their row says.
    await press(/^Treat Dispenser/);
    await expect(button(/^Treat Dispenser ×1/)).toBeVisible();
    await press(/^Get promoted \(/);
    await expect(button(/^Software Developer/)).toBeVisible();
    await press(/^Merits/);
    await button(/^Buy/).first().dispatchEvent('click');
    await expect(page.getByText('1/10')).toBeVisible();
    await press(/Milestones/);
    await press(/Awards/);
    await press(/Upgrades/);
    await button('Close').click();

    const { moves, watched } = await page.evaluate(() => {
      const w = window as unknown as { moves: string[]; watched: string[] };
      return { moves: w.moves, watched: w.watched.join() };
    });
    for (const part of STEADY.split(', '))
      expect(watched).toContain(part.slice(1));
    expect(moves).toEqual([]);
  });
