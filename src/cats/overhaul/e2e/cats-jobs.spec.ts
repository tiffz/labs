import { test, expect } from '../../../../e2e/labsTest';
import type { Page } from '@playwright/test';
import { jobData } from '../data/jobData';
import { newGame } from '../game/newGame';
import type { GameState } from '../game/types';
import { newStory } from '../story/progress';

const start = async (page: Page, changes: Partial<GameState>) => {
  const story = { ...newStory(), pets: 100, merits: 200, told: ['cat', 'allowed', 'purr', 'lean', 'hired'] };
  await page.addInitScript(
    (save) => localStorage.setItem('cats:save:v1', save),
    JSON.stringify({ ...newGame(), catHas: ['waited'], story, ...changes })
  );
  await page.goto('/cats/overhaul/?overlay=0');
};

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

// Testers were hired in the middle of a run of taps, and the run went on to buy promotions.
test('a run of taps on Interview stops at the job, and a new tap promotes you', async ({ page }) => {
  await start(page, { love: 1e6, unlockedJobs: ['box_factory'] });
  const button = page.locator('.step-button');
  const { x, y, width, height } = (await button.boundingBox())!;
  const title = page.locator('.job-card-text h2');
  for (let taps = 0; (await title.innerText()) !== 'Box Intern' && taps < 100; taps++) {
    await page.mouse.click(x + width / 2, y + height / 2);
    await page.waitForTimeout(150);
  }
  for (let taps = 0; taps < 12; taps++) {
    await page.mouse.click(x + width / 2, y + height / 2);
    await page.waitForTimeout(150);
  }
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

const pressEvery = async (page: Page, gap: number, ms: number) => {
  const { x, y, width, height } = (await page.locator('.step-button').boundingBox())!;
  for (const from = Date.now(); Date.now() - from < ms; await page.waitForTimeout(gap))
    await page.mouse.click(x + width / 2, y + height / 2);
};
const levelNow = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('cats:save:v1')!).jobLevels.software_developer ?? 0) as Promise<number>;

// A run of taps went on past the hire and spent 800,000 hearts.
for (const gap of [80, 150])
  test(`taps every ${gap} ms for three seconds buy nothing but the job`, async ({ page }) => {
    await sureHire(page);
    await page.getByRole('button', { name: 'Software Developer' }).click();
    await pressEvery(page, gap, 3000);
    const button = page.locator('.step-button');
    await expect(button).toHaveText(/Get promoted/);
    await expect(button).not.toHaveClass(/ready/);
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
  await button.click();
  await page.waitForTimeout(800);
  await button.dispatchEvent('click');
  await page.waitForTimeout(300);
  expect(await levelNow(page)).toBe(1);
  await pressEvery(page, 600, 2400);
  await expect.poll(() => levelNow(page)).toBeGreaterThan(1);
});

// A tester pressed a lit Interview eight times, twice a second, and nothing happened.
test('Interview works at once when you turn to a job', async ({ page }) => {
  await sureHire(page, 0);
  await page.getByRole('button', { name: 'Software Developer' }).click();
  // Not `click()`, which waits until the button is enabled.
  await pressEvery(page, 540, 3500);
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
