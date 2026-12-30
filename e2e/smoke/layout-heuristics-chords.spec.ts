import type { Page } from '@playwright/test';
import { test, expect } from '../labsTest';
import { runHorizontalScrollHeuristicInBrowser } from '../helpers/horizontalScrollHeuristic';
import {
  expectBarInBudget,
  expectPanelFitsAcross,
  expectUnderStrip,
  PHONE_BARS,
} from '../helpers/phoneBar';
import { runPolishHeuristicInBrowser } from '../helpers/polishHeuristic';

/** Chords opens on a random song. Pass `query` when the check depends on how long the song is. */
async function openChords(page: Page, width = 390, height = 844, query = '') {
  await page.setViewportSize({ width, height });
  await page.goto(`/chords/${query}`);
  await expect(
    page.locator('.chord-score-container .vf-stavenote').first()
  ).toBeVisible({ timeout: 30_000 });
}

const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: true });

test.describe('Chords layout heuristics', () => {
  for (const { width, height, ...budget } of PHONE_BARS) {
    test(`${width}x${height}: the bar is ${budget.rows} row(s), and stays while the page scrolls to its end`, async ({
      page,
    }) => {
      // Eight chords. The three-chord song fits a 390x844 screen, so there is nothing to scroll.
      await openChords(page, width, height, `?progression=${encodeURIComponent('I–V–vi–iii–IV–I–IV–V')}`);
      const bar = page.locator('.chords-playback-controls');
      await expectBarInBudget(bar, budget);

      const result = await page.evaluate(
        runHorizontalScrollHeuristicInBrowser,
        { rootSelector: '#root' }
      );
      expect(result.ok, JSON.stringify(result)).toBe(true);

      // A fixed-height shell kept the last chords and the credits out of reach.
      await page.mouse.move(width / 2, height - 40);
      await expect(async () => {
        await page.mouse.wheel(0, 800);
        await expect(page.getByText('Salamander Grand Piano')).toBeInViewport({
          timeout: 500,
        });
      }).toPass();
      await expect(button(page, 'Play')).toBeInViewport({ ratio: 1 });
      await expect
        .poll(async () => (await bar.boundingBox())!.y)
        .toBeLessThanOrEqual(0.5);
    });
  }

  test('phone: Back returns the first song, even after a reload', async ({ page }) => {
    await openChords(page);
    // Its chords by name, and the values in the bar.
    const song = () =>
      page.evaluate(() =>
        [
          ...document.querySelectorAll(
            '.chord-score-container svg > text, .music-value-cell__value'
          ),
        ].map((el) => el.textContent)
      );
    const first = await song();
    await expect(page).toHaveURL(/tempo=/);
    const address = page.url();
    await button(page, 'Randomize').click();
    await expect(page).not.toHaveURL(address);
    await expect.poll(song).not.toEqual(first);
    // Go back as soon as the reloaded page draws. Its own address was still waiting to be written
    // then, and landed on the entry Back had gone to.
    await page.addInitScript(() => {
      const [load] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
      if (load.type !== 'reload') return;
      const drawn = new MutationObserver(() => {
        if (!document.querySelector('.play-button')) return;
        drawn.disconnect();
        window.history.back();
      });
      drawn.observe(document, { subtree: true, childList: true });
    });
    await page.reload();
    await expect(page).toHaveURL(address);
    await expect.poll(song).toEqual(first);
    // Past the 200 ms that address writes wait.
    await page.waitForTimeout(500);
    expect(page.url()).toBe(address);
  });

  test('the progression heads the score on a phone, and says when it is locked', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/chords/?progressionText=${encodeURIComponent('ii–V–I–vi')}&key=C`);
    const heading = page.getByRole('heading', { name: 'ii–V–I–vi' });
    await expect(heading).toBeInViewport({ ratio: 1, timeout: 15_000 });
    await button(page, 'Customize').click();
    await page.getByRole('button', { name: 'Lock progression' }).click();
    await page.keyboard.press('Escape');
    await expect(heading).toHaveAccessibleName('Locked ii–V–I–vi');
    // The side panel shows it there.
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(heading).toHaveCount(0);
  });

  test('360px: with all three values locked, each still fits its cell', async ({
    page,
  }) => {
    await openChords(page, 360, 640);
    // The widest of each.
    for (const [name, value] of [
      ['Tempo', '200'],
      ['Key', 'Db'],
      ['Meter', '12/8'],
    ]) {
      await button(page, new RegExp(`^${name}, `)).click();
      await button(page, value).click();
      await button(page, 'Lock from randomizing').click();
      await page.keyboard.press('Escape');
      await expect(
        button(page, new RegExp(`^${name}, .*, locked$`))
      ).toBeVisible();
    }
    const strip = page.locator('.chords-song-strip');
    const locked = await strip.innerText();
    for (let i = 0; i < 5; i += 1) {
      await button(page, 'Randomize').click();
    }
    expect(await strip.innerText()).toBe(locked);
    await expectBarInBudget(page.locator('.chords-playback-controls'), {
      rows: 2,
      tallest: 120,
    });
  });

  test('phone: each staff ends where its card ends, whatever the song', async ({
    page,
  }) => {
    await openChords(page);
    const card = page.locator('.chord-score-container');
    for (let i = 0; i < 6; i += 1) {
      await button(page, 'Randomize').click();
      const gap = () =>
        card.evaluate((el) => {
          const staves = [...el.querySelectorAll('.vf-stave')];
          const right = Math.max(
            ...staves.map((stave) => stave.getBoundingClientRect().right)
          );
          return el.getBoundingClientRect().right - right;
        });
      await expect.poll(gap).toBeGreaterThanOrEqual(0);
      await expect.poll(gap).toBeLessThan(24);
    }
  });

  // Twelve eighths after a key signature are wider than a phone. The staff fitted and the last two
  // chords ran off it, so measure the notes too.
  for (const { width, key } of [
    { width: 390, key: 'A' },
    { width: 360, key: 'F#' },
  ]) {
    test(`${width}px: every note of 12/8 in ${key} is on its staff, and no name touches a note`, async ({
      page,
    }) => {
      await openChords(page, width, 844);
      await button(page, /^Meter, /).click();
      await button(page, '12/8').click();
      await page.keyboard.press('Escape');
      await button(page, /^Key, /).click();
      await button(page, key).click();
      await page.keyboard.press('Escape');
      await button(page, 'Customize').click();
      await page
        .getByRole('button', { name: 'Choose Eighth Notes chord style' })
        .click();
      await page.keyboard.press('Escape');
      const found = () =>
        page.locator('.chord-score-container').evaluate((el) => {
          const boxes = (selector: string) =>
            [...el.querySelectorAll(selector)].map((node) =>
              node.getBoundingClientRect()
            );
          const staffEnd = Math.max(
            ...boxes('.vf-stave').map((box) => box.right)
          );
          // Not the heads: their font gives each a box several times its ink.
          const stems = boxes('.vf-stem, .vf-beam');
          return {
            notes: boxes('.vf-notehead').length > 80,
            pastTheStaff: [...boxes('.vf-notehead'), ...stems].filter(
              (box) => box.right > staffEnd
            ).length,
            namesOnNotes: boxes('svg > text').filter((name) =>
              stems.some(
                (box) =>
                  Math.min(name.right, box.right) >
                    Math.max(name.left, box.left) + 1 &&
                  Math.min(name.bottom, box.bottom) >
                    Math.max(name.top, box.top) + 1
              )
            ).length,
          };
        });
      await expect
        .poll(found)
        .toEqual({ notes: true, pastTheStaff: 0, namesOnNotes: 0 });
    });
  }

  test('phone: what the bar folds away is one tap further', async ({
    page,
  }) => {
    await openChords(page);
    const polish = async (what: string) =>
      expect
        .poll(() => page.evaluate(runPolishHeuristicInBrowser), {
          message: what,
        })
        .toEqual([]);

    await button(page, /^Tempo, /).click();
    await polish('tempo picker');
    const strip = page.locator('.chords-song-strip');
    await expectUnderStrip(page.locator('.music-value-picker'), strip);
    await button(page, '120').click();
    await expect(button(page, 'Random tempo')).toBeInViewport();
    await page.keyboard.press('Escape');
    await expect(button(page, 'Tempo, 120 bpm')).toBeVisible();

    await button(page, /^Key, /).click();
    await polish('key picker');
    await expectUnderStrip(page.locator('.music-value-key-picker'), strip);
    await expect(button(page, 'Random key')).toBeInViewport();
    await page.keyboard.press('Escape');

    await button(page, /^Meter, /).click();
    await polish('meter picker');
    await expectUnderStrip(page.locator('.music-value-picker'), strip);
    await button(page, '6/8').click();
    await page.keyboard.press('Escape');
    await expect(button(page, 'Meter, 6/8')).toBeVisible();

    await button(page, 'More').click();
    await polish('menu');
    await page.getByRole('menuitem', { name: 'Sound and volume' }).click();
    await expect(page.locator('.chords-playback-settings-popover')).toBeInViewport({
      ratio: 0.99,
    });
    await polish('sound and volume');
    await page.keyboard.press('Escape');

    await button(page, 'More').click();
    await page.getByRole('menuitem', { name: 'Export…' }).click();
    // The popover clipped 13px of the panel, and its Export button with it.
    const panel = page.locator('.shared-export-panel');
    // The checkboxes were the browser's blue beside radio buttons in the app's colour.
    await expect(panel).toBeVisible();
    const colours = await panel
      .locator('input')
      .evaluateAll((inputs) => inputs.map((input) => getComputedStyle(input).accentColor));
    const appColour = await panel.evaluate((el) => {
      const probe = el.appendChild(document.createElement('i'));
      probe.style.color = 'var(--theme-primary)';
      const { color } = getComputedStyle(probe);
      probe.remove();
      return color;
    });
    expect([...new Set(colours)]).toEqual([appColour]);
    await expect
      .poll(() =>
        panel.evaluate(
          (el) => el.parentElement!.clientWidth - (el as HTMLElement).offsetWidth
        )
      )
      .toBeGreaterThanOrEqual(0);
    await expectPanelFitsAcross(panel);
    await page.keyboard.press('Escape');

    await button(page, 'Customize').click();
    const drawer = page.getByRole('dialog', { name: 'Customize' });
    await expect(drawer.getByText('Progression:')).toBeInViewport();
    // Shown once: these three are in the bar.
    for (const label of ['Tempo:', 'Key:', 'Time Signature']) {
      await expect(drawer.getByText(label)).toHaveCount(0);
    }
    await polish('drawer');
    // The dice and locks sat at a different place in every row.
    for (const side of ['dice', 'lock']) {
      const lefts = await drawer
        .locator(
          side === 'dice'
            ? '.option-chip-dice, .control-section-randomize'
            : '.option-chip-lock, .control-section-lock'
        )
        .evaluateAll((all) => all.map((el) => el.getBoundingClientRect().left));
      expect(lefts).toHaveLength(3);
      expect(Math.max(...lefts) - Math.min(...lefts)).toBeLessThanOrEqual(1);
    }
  });
});
