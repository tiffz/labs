import { test, expect } from '../../../../e2e/labsTest';
import type { Page } from '@playwright/test';
import { newGame } from '../game/newGame';
import { newStory } from '../story/progress';

const THINGS = [
  'Slow Feeder',
  'Treat Dispenser',
  'Cardboard Box',
  'Heated Bed',
  'Catnip Garden',
  'Cat Tree',
  'Window Perch',
  'Ceramic Bowl',
  'Heated Bed',
];

const open = async (page: Page, width = 390, height = 844) => {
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
};

type Watch = { best: number };

/**
 * Buys a thing, and keeps the most of it that was ever in the picture, with no button or cat over it.
 * The page does both, because the view stays there for only 2.2 seconds.
 */
const buyAndWatch = (page: Page, name: string, first?: Look) =>
  page.evaluate(
    ({ name, first }) => {
      const old = new Set(document.querySelectorAll('[data-furniture]'));
      const seen = () => {
        const el = [...document.querySelectorAll('[data-furniture]')].find(
          (one) => !old.has(one)
        );
        if (!el) return 0;
        const drawn = [
          ...el.querySelectorAll<SVGElement>(
            'path, ellipse, circle, rect, polygon'
          ),
        ];
        for (const shape of drawn) shape.style.pointerEvents = 'visiblePainted';
        const box = el.getBoundingClientRect();
        let all = 0;
        let shown = 0;
        for (let i = 0; i < 400; i++) {
          const x = box.left + (((i % 20) + 0.5) / 20) * box.width;
          const y = box.top + ((Math.floor(i / 20) + 0.5) / 20) * box.height;
          // Off the edge of the window, nothing is found at all.
          const isOut = x < 0 || y < 0 || x > innerWidth || y > innerHeight;
          const stack = isOut ? [] : document.elementsFromPoint(x, y);
          if (!isOut && !stack.some((at) => drawn.includes(at as SVGElement)))
            continue;
          all++;
          // The cat's picture is wider than the cat.
          const over = stack.find(
            (at) => !at.matches('svg.cat-svg, [data-testid="cat"]')
          );
          if (
            over?.closest('.world-viewport') &&
            !over.closest('button:not(.owned-item-button), [data-testid="cat"]')
          )
            shown++;
        }
        return all ? shown / all : 0;
      };
      if (first) document.querySelector<HTMLElement>(`.${first}`)!.click();
      const watch = window as unknown as Watch;
      watch.best = 0;
      const until = performance.now() + 2200;
      const look = () => {
        watch.best = Math.max(watch.best, seen());
        if (performance.now() < until) setTimeout(look, 100);
      };
      const card = [
        ...document.querySelectorAll<HTMLElement>('.thing-card'),
      ].find((one) => one.textContent!.includes(name))!;
      card.click();
      look();
    },
    { name, first }
  );

/** How far the cat is from the middle of the room you see. None if the room ends on that side. */
const offCentre = (page: Page) =>
  page.evaluate(() => {
    const cat = document
      .querySelector('[data-testid="cat-body"]')!
      .getBoundingClientRect();
    const room = document
      .querySelector('.world-viewport')!
      .getBoundingClientRect();
    const off = (cat.left + cat.right) / 2 - (room.left + room.right) / 2;
    const end = off < 0 ? '.pan-left:disabled' : '.pan-right:disabled';
    return document.querySelector(end) ? 0 : Math.abs(off);
  });

type Look = 'pan-left' | 'pan-right' | 'ArrowLeft' | 'recenter-button';

for (const [width, height] of [
  [1440, 900],
  [390, 844],
  [844, 390],
])
  // Three blind testers stopped at minute 6: they bought things, and the room in front of them never changed.
  test(`?try=all: you see everything you buy arrive at ${width} x ${height}`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await open(page, width, height);
    for (const name of THINGS) {
      await buyAndWatch(page, name);
      await expect
        .poll(() => page.evaluate(() => (window as unknown as Watch).best), {
          message: name,
          timeout: 4000,
        })
        // The tree and the first bed have one place each, so the cat or a button may be before a part.
        .toBeGreaterThan(0.5);
      await expect
        .poll(() => offCentre(page), {
          message: `the view comes back after the ${name}`,
          timeout: 15_000,
        })
        .toBeLessThan(40);
    }
  });

// The show took the view back from a player who had just looked elsewhere.
for (const look of ['pan-right', 'ArrowLeft', 'recenter-button'] as Look[])
  test(`?try=all: ${look} ends the show`, async ({ page }) => {
    await open(page);
    // The page keeps the time: a look round holds the view for only 1.2 seconds.
    const { shown, back } = await page.evaluate(async (look) => {
      const at = () =>
        document.querySelector('.world-content')!.getBoundingClientRect().left;
      const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
      const start = at();
      [...document.querySelectorAll<HTMLElement>('.thing-card')]
        .find((one) => one.textContent!.includes('Cat Tree'))!
        .click();
      await wait(1000);
      const tree = at();
      if (look.startsWith('Arrow'))
        window.dispatchEvent(new KeyboardEvent('keydown', { key: look }));
      else document.querySelector<HTMLElement>(`.${look}`)!.click();
      await wait(900);
      return { shown: tree - start, back: tree - at() };
    }, look);
    expect(shown).toBeGreaterThan(60);
    expect(Math.abs(back)).toBeGreaterThan(30);
  });

test('?try=all: a new thing shows even if you just looked elsewhere', async ({
  page,
}) => {
  await open(page);
  await buyAndWatch(page, 'Cat Tree', 'pan-right');
  await expect
    .poll(() => page.evaluate(() => (window as unknown as Watch).best))
    .toBeGreaterThan(0.5);
  // The show is over, and the view stays with the cat.
  await page.waitForTimeout(3500);
  for (let i = 0; i < 5; i++) {
    expect(await offCentre(page)).toBeLessThan(40);
    await page.waitForTimeout(300);
  }
});

test('?try=all: with reduced motion the view jumps to the new thing', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  const places = await page.evaluate(async () => {
    const at = () =>
      Math.round(
        document.querySelector('.world-content')!.getBoundingClientRect().left
      );
    const seen = new Set([at()]);
    [...document.querySelectorAll<HTMLElement>('.thing-card')]
      .find((one) => one.textContent!.includes('Cat Tree'))!
      .click();
    for (const from = performance.now(); performance.now() - from < 3500;) {
      await new Promise(requestAnimationFrame);
      seen.add(at());
    }
    return [...seen];
  });
  // There and back, and nothing between.
  expect(places).toHaveLength(2);
});
