import { test, expect } from '../../../../e2e/labsTest';
import type { Page } from '@playwright/test';
import { jobData } from '../data/jobData';
import { rejectionReasons } from '../systems/interviewSystem';
import { newGame } from '../game/newGame';
import type { GameState } from '../game/types';
import { newStory } from '../story/progress';

const start = async (page: Page, changes: Partial<GameState> = {}) => {
  const story = { ...newStory(), pets: 100, merits: 200, told: ['cat', 'allowed', 'purr', 'lean', 'hired'] };
  await page.addInitScript(
    (save) => localStorage.setItem('cats:save:v1', save),
    JSON.stringify({ ...newGame(), catHas: ['waited'], story, ...changes })
  );
  await page.goto('/cats/overhaul/?overlay=0');
};

/** Presses the job button again and again. The page keeps the time, because a slow machine cannot. */
const tapEvery = async (page: Page, gap: number, taps: number) =>
  page.evaluate(
    ({ gap, taps }) =>
      new Promise<void>((done) => {
        let left = taps;
        const tap = () => {
          const button = document.querySelector('.step-button')!;
          button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
          (button as HTMLElement).click();
          left -= 1;
          if (left > 0) setTimeout(tap, gap);
          else done();
        };
        tap();
      }),
    { gap, taps }
  );

// Blind testers were told to start a new job, and never saw the last two behind the Merits button.
for (const [width, height] of [
  [360, 740],
  [390, 844],
  [1440, 900],
])
  test(`all nine jobs can be seen and pressed at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await start(page, {
      unlockedJobs: jobData.map(({ id }) => id),
      jobLevels: Object.fromEntries(jobData.map(({ id }) => [id, 1])),
    });
    const icons = page.locator('.job-icon-button');
    await expect(icons).toHaveCount(9);
    await expect(page.locator('.merits-button')).toBeVisible();
    const wrong = await icons.evaluateAll((buttons) => {
      const panel = document.querySelector('.story-panel')!.getBoundingClientRect();
      return buttons.flatMap((button) => {
        const { left, right, top, bottom, width, height } = button.getBoundingClientRect();
        const isInside =
          left >= panel.left && right <= Math.min(panel.right, innerWidth) && top >= panel.top && bottom <= innerHeight;
        const isOnTop = [left + 1, (left + right) / 2, right - 1].every((x) =>
          button.contains(document.elementFromPoint(x, (top + bottom) / 2))
        );
        return isInside && isOnTop && Math.min(width, height) >= 40 ? [] : [button.getAttribute('aria-label')];
      });
    });
    expect(wrong).toEqual([]);
  });

// Testers took a lone seventh icon on a second line for a fault.
for (const jobs of [7, 9])
  test(`${jobs} jobs stand on one line`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    const ids = jobData.slice(0, jobs).map(({ id }) => id);
    await start(page, { unlockedJobs: ids, jobLevels: Object.fromEntries(ids.map((id) => [id, 1])) });
    const icons = page.locator('.job-icon-button');
    await expect(icons).toHaveCount(jobs);
    const tops = await icons.evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().top));
    expect(new Set(tops).size).toBe(1);
  });

test('asking again after a rejection is free, and shows no price', async ({ page }) => {
  await start(page, { love: 1e4 });
  const button = page.locator('.step-button');
  await expect(button).toHaveText(/Interview\s*5/);
  await button.click();
  await expect(page.locator('.job-reason')).toBeVisible();
  await expect(button).toHaveText('Interview');
});

// "Your 5 year goal was to pet your cat" lost its last word at 1024 px.
for (const width of [360, 1024])
  test(`every rejection is whole, inside its card, at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 768 });
    await start(page, { love: 1e4 });
    await page.locator('.step-button').click();
    await expect(page.locator('.job-reason')).toBeVisible();
    const cut = await page.locator('.job-reason').evaluate((line, reasons) => {
      const card = line.closest('.job-card')!.getBoundingClientRect();
      return reasons.filter((reason) => {
        line.textContent = `\u201c${reason}\u201d`;
        const { top } = line.parentElement!.getBoundingClientRect();
        return line.scrollWidth > line.clientWidth || top < card.top || line.getBoundingClientRect().bottom > card.bottom;
      });
    }, rejectionReasons);
    expect(cut).toEqual([]);
  });

// Testers were hired in the middle of a run of taps, and the run went on to buy promotions.
test('a run of taps on Interview stops at the job, and a new tap promotes you', async ({ page }) => {
  await start(page, { love: 1e6, unlockedJobs: ['box_factory'] });
  const button = page.locator('.step-button');
  const title = page.locator('.job-card-text h2');
  // Three are enough to be hired, and the rest are the run going on.
  await tapEvery(page, 150, 15);
  await expect(title).toHaveText('Box Intern');
  await expect(button).toHaveAttribute('aria-disabled', 'false');
  await button.click();
  await expect(title).not.toHaveText('Box Intern');
});

/** Two jobs, and the second is sure to take you. */
const sureHire = (page: Page, rejections = 3) =>
  start(page, {
    love: 1e6,
    unlockedJobs: ['box_factory', 'software_developer'],
    jobLevels: { box_factory: 1 },
    jobInterviews: { software_developer: { hasOffer: false, rejections } },
  });

const levelNow = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('cats:save:v1')!).jobLevels.software_developer ?? 0) as Promise<number>;

// A run of taps went on past the hire and spent 800,000 hearts.
for (const gap of [80, 150])
  test(`taps every ${gap} ms for three seconds buy nothing but the job`, async ({ page }) => {
    await sureHire(page);
    await page.getByRole('button', { name: 'Software Developer' }).click();
    await tapEvery(page, gap, Math.round(3000 / gap));
    const button = page.locator('.step-button');
    await expect(button).toHaveText(/Get promoted/);
    // Once the taps stop, it lights up, and a lit button works.
    await expect(button).toHaveClass(/ready/);
    expect(await levelNow(page)).toBe(1);
    await button.click();
    await expect.poll(() => levelNow(page)).toBe(2);
  });

test('a press soon after the hire buys nothing, and a steady hand gets through', async ({ page }) => {
  await sureHire(page);
  await page.getByRole('button', { name: 'Software Developer' }).click();
  const button = page.locator('.step-button');
  await tapEvery(page, 800, 2);
  await expect(button).toHaveText(/Get promoted/);
  await page.waitForTimeout(300);
  expect(await levelNow(page)).toBe(1);
  await tapEvery(page, 600, 5);
  await expect.poll(() => levelNow(page)).toBeGreaterThan(1);
});

// A tester pressed a lit Interview eight times, twice a second, and nothing happened.
test('Interview works at once when you turn to a job', async ({ page }) => {
  await sureHire(page, 0);
  await page.getByRole('button', { name: 'Software Developer' }).click();
  await tapEvery(page, 540, 7);
  await expect(page.locator('.currency-chip').first()).not.toHaveText('1M');
});

for (const [width, height] of [
  [360, 740],
  [1440, 900],
])
  test(`a long title keeps clear of the icons at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await start(page, { unlockedJobs: ['box_factory', 'librarian'], jobLevels: { box_factory: 1, librarian: 5 } });
    await expect(page.getByRole('heading', { name: 'Director of Dewey Decimal Disturbance' })).toBeVisible();
    expect((await page.locator('.job-card-text').boundingBox())!.height).toBeLessThan(40);
  });

test('a held Enter key is one press', async ({ page }) => {
  await sureHire(page);
  await page.getByRole('button', { name: 'Software Developer' }).click();
  const button = page.locator('.step-button');
  await button.focus();
  // Each `down` after the first is a repeat, as when a key is held.
  for (const from = Date.now(); Date.now() - from < 6000; await page.waitForTimeout(100)) await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expect(button).toHaveText(/Get promoted/);
  expect(await levelNow(page)).toBe(1);
});

test('the name of a job says when there is something to do in it', async ({ page }) => {
  await sureHire(page);
  await expect(page.getByRole('button', { name: 'Software Developer, new' })).toBeVisible();
});

// At 769 to 853 px, an upright tablet, the shop cut off the merits.
for (const width of [769, 820, 853, 870, 881, 1024])
  test(`the merits button is whole at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1180 });
    await start(page, { jobLevels: { box_factory: 1 } });
    const button = page.locator('.merits-button');
    await expect(button).toBeVisible();
    const cut = await button.evaluate((el) => {
      const { left, right, top, bottom } = el.getBoundingClientRect();
      return [left + 2, (left + right) / 2, right - 2].filter(
        (x) => !el.contains(document.elementFromPoint(x, (top + bottom) / 2))
      );
    });
    expect(cut).toEqual([]);
  });
