import type { Page } from '@playwright/test';
import { test, expect } from '../labsTest';
import { runHorizontalScrollHeuristicInBrowser } from '../helpers/horizontalScrollHeuristic';
import {
  expectBarInBudget,
  expectFitsAcross,
  expectPanelFitsAcross,
  expectUnderStrip,
  PHONE_BARS,
} from '../helpers/phoneBar';
import { runPolishHeuristicInBrowser } from '../helpers/polishHeuristic';

async function expectPolished(page: Page, what: string) {
  await expect
    .poll(() => page.evaluate(runPolishHeuristicInBrowser), { message: what })
    .toEqual([]);
}

test.describe('Drums layout heuristics', () => {
  test('main has no horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/drums/');
    await expect(
      page.getByRole('heading', { name: 'Darbuka Rhythm Trainer' })
    ).toBeVisible({
      timeout: 15_000,
    });

    const result = await page.evaluate(runHorizontalScrollHeuristicInBrowser, {
      rootSelector: 'main#main, #root',
    });
    expect(result.ok, result.ok ? '' : JSON.stringify(result)).toBe(true);
  });

  test('narrow phone main has no horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/drums/');
    await expect(
      page.getByRole('heading', { name: 'Darbuka Rhythm Trainer' })
    ).toBeVisible({
      timeout: 15_000,
    });

    const result = await page.evaluate(runHorizontalScrollHeuristicInBrowser, {
      rootSelector: 'main#main, #root',
    });
    expect(result.ok, result.ok ? '' : JSON.stringify(result)).toBe(true);
  });

  // docs/RESPONSIVE_DESIGN.md § Tool palettes become bottom sheets. Stacked below the page, the
  // palette sat a full screen under the staff it edits.
  test('phone: palette is a bottom sheet that leaves the staff in view', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/drums/');
    const staff = page.locator('.vexflow-container');
    await expect(staff.locator('svg').first()).toBeVisible({ timeout: 30_000 });

    // The edit icons stay inside their card (they ran 31px past it at this width).
    const card = await page.locator('.input-section').boundingBox();
    const icons = await page.locator('.icon-button-group').boundingBox();
    expect(icons!.x + icons!.width).toBeLessThanOrEqual(card!.x + card!.width);

    const toggle = page.getByRole('button', { name: 'Note palette' });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    const closed = await page.locator('.palette-sidebar').boundingBox();
    expect(closed!.y + closed!.height).toBeLessThanOrEqual(844 + 1);
    expect(closed!.height).toBeLessThan(80);

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect
      .poll(async () => {
        const sheet = await page.locator('.palette-sidebar').boundingBox();
        const notes = await staff.boundingBox();
        return notes!.y + notes!.height <= sheet!.y;
      })
      .toBe(true);
    // Play stays above the staff: the bar once left with the page, so each new note cost a scroll
    // back up to hear it.
    await expect(page.getByRole('button', { name: /^Play rhythm/ })).toBeInViewport({ ratio: 1 });
    await expect
      .poll(async () => {
        const bar = await page.locator('.playback-controls-bar').boundingBox();
        const notes = await staff.boundingBox();
        return [bar!.y, notes!.y >= bar!.y + bar!.height];
      })
      .toEqual([0, true]);

    const notation = page.locator('#rhythm-notation-input');
    const before = await notation.inputValue();
    await page
      .locator('.palette-button-simple:not([disabled])')
      .first()
      .click();
    await expect(notation).not.toHaveValue(before);
  });

  test('desktop: palette stays a sidebar with no sheet toggle', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/drums/');
    await expect(
      page.getByRole('heading', { name: 'Darbuka Rhythm Trainer' })
    ).toBeVisible({
      timeout: 15_000,
    });
    await expect(
      page.getByRole('button', { name: 'Note palette' })
    ).toBeHidden();
    await expect(page.locator('.palette-button-simple').first()).toBeVisible();
  });

  // docs/RESPONSIVE_DESIGN.md § Toolbars. A bar that lets flex-wrap decide strands its last group
  // on a row of its own; `npm run mobile:ladder` found this at every width from 641 to 1024.
  test('900px: Play is the one filled button, and the rhythm tools fold behind ⋯', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 900, height: 900 });
    await page.goto('/drums/');
    await expect(
      page.getByRole('button', { name: 'More for this rhythm' })
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.icon-button-group .icon-button')).toHaveCount(4);
    const white = 'rgb(255, 255, 255)';
    await expect(page.locator('.load-rhythm-button')).toHaveCSS('background-color', white);
    await expect(page.locator('.play-button')).not.toHaveCSS('background-color', white);
  });

  test('phone: the notation guide opens across the card on a tap, and closes on the next', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 360, height: 640 },
      hasTouch: true,
      isMobile: true,
    });
    const page = await context.newPage();
    await page.goto('/drums/');
    const help = page.getByRole('button', { name: 'Show notation help' });
    const guide = page.locator('.notation-guide-tooltip');
    await help.tap({ timeout: 15_000 });
    // It hung from the "?" and ran 115px off the screen, with Tak and Slap out of reach.
    await expectFitsAcross(guide);
    const card = await page.locator('.input-section').boundingBox();
    expect((await guide.boundingBox())!.width).toBeGreaterThan(card!.width - 6);
    await page.getByRole('heading', { name: 'Darbuka Rhythm Trainer' }).tap();
    await expect(guide).toBeHidden();
    await context.close();
  });

  for (const width of [700, 1024]) {
    test(`${width}px: playback bar is one row`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/drums/');
      const play = page.locator('.playback-buttons');
      const tools = page.locator('.right-controls-group');
      await expect(tools).toBeVisible({ timeout: 15_000 });
      const [p, t, timing] = await Promise.all([
        play.boundingBox(),
        tools.boundingBox(),
        page.locator('.timing-controls').boundingBox(),
      ]);
      // Same row: each group's vertical span overlaps the play button's.
      for (const box of [t!, timing!]) {
        expect(box.y).toBeLessThan(p!.y + p!.height);
        expect(box.y + box.height).toBeGreaterThan(p!.y);
      }
    });
  }

  test('360px phone with touch: the edit icons share one row with Load rhythm', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 360, height: 800 },
      hasTouch: true,
      isMobile: true,
    });
    const page = await context.newPage();
    await page.goto('/drums/');
    const icons = page.locator(
      '.load-rhythm-button, .icon-button-group .icon-button'
    );
    await expect(icons.first()).toBeVisible({ timeout: 15_000 });
    const tops = await icons.evaluateAll((els) =>
      els.map((el) => Math.round(el.getBoundingClientRect().top))
    );
    // Load rhythm, undo, redo, delete last note and ⋯. Seven icons shrank below 44px to fit.
    expect(tops.length).toBe(5);
    expect(new Set(tops).size, JSON.stringify(tops)).toBe(1);
    const sizes = await icons.evaluateAll((els) =>
      els.map((el) => el.getBoundingClientRect().height)
    );
    for (const h of sizes) expect(h).toBeGreaterThanOrEqual(44);
    await context.close();
  });

  for (const { width, height, ...budget } of PHONE_BARS) {
    test(`${width}x${height}: the bar is ${budget.rows} row(s) in 7/8 too`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/drums/?time=7/8');
      // The grouping field used to sit on top of the tempo here.
      await expect(
        page.getByRole('button', { name: /^Meter, 7\/8, grouped / })
      ).toBeVisible({ timeout: 15_000 });
      await expectBarInBudget(page.locator('.playback-controls-bar'), budget);
    });
  }

  // The staff started under the fold, below a notation card as wide as the screen.
  for (const { width, height } of [
    { width: 667, height: 375 },
    { width: 750, height: 342 },
    { width: 844, height: 390 },
  ]) {
    test(`${width}x${height}: the staff is whole on the first screen of a phone on its side`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/drums/');
      await expect(page.locator('.vexflow-container .vf-stave').first()).toBeVisible({
        timeout: 30_000,
      });
      const inTheWay = () =>
        page.evaluate(() => {
          const box = (selector: string) =>
            document.querySelector(selector)!.getBoundingClientRect();
          const staff = box('.vexflow-container .vf-stave');
          const card = box('.input-section');
          return {
            bar: staff.top < box('.playback-controls-bar').bottom,
            palette: staff.bottom > box('.palette-sidebar').top,
            card: staff.left < card.right && staff.top < card.bottom,
            edge: staff.right > document.documentElement.clientWidth,
          };
        });
      await expect
        .poll(inTheWay)
        .toEqual({ bar: false, palette: false, card: false, edge: false });
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
    });
  }

  // The sheet covered the notes on a phone on its side, and the end of a long rhythm on any phone.
  for (const { width, height, bars } of [
    { width: 750, height: 342, bars: 1 },
    { width: 390, height: 844, bars: 5 },
  ]) {
    test(`${width}x${height}: opening the palette keeps the last of ${bars} line(s) in view, drum signs too`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.goto(`/drums/?rhythm=${encodeURIComponent('D-T-__T-D---T---'.repeat(bars))}`);
      const lines = page.locator('.vexflow-container .vf-stave');
      await expect(lines).toHaveCount(bars, { timeout: 30_000 });
      await page.getByRole('button', { name: 'Note palette' }).click();
      const room = () =>
        lines.last().evaluate((line) => {
          const edge = (selector: string) =>
            document.querySelector(selector)!.getBoundingClientRect();
          const staff = line.getBoundingClientRect();
          return {
            // The signs stand up to 28px above the line.
            above: staff.top - 28 - edge('.playback-controls-bar').bottom >= 0,
            below: edge('.palette-sidebar').top - staff.bottom >= 8,
          };
        });
      await expect.poll(room).toEqual({ above: true, below: true });
    });
  }

  test('phone: a tap selects the note under it, and opening the palette brings it back in view', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/drums/?rhythm=${encodeURIComponent('D-T-__T-D---T---'.repeat(9))}`);
    const notes = page.locator('.vexflow-container .vf-stavenote');
    await expect(notes).toHaveCount(54, { timeout: 30_000 });
    // A note's box runs well below its head, which sits about 92px down.
    const first = (await notes.first().boundingBox())!;
    const before = await page.evaluate(() => window.scrollY);
    await page.mouse.click(first.x + first.width / 2, first.y + 92);
    const selected = page.locator('.vexflow-container .selection-highlight');
    await expect(selected).toHaveCount(1);
    // The staff is taller than the page. The page used to jump, and a note lines below was selected.
    expect(await page.evaluate(() => window.scrollY)).toBe(before);
    const line = (await page.locator('.vexflow-container .vf-stave').first().boundingBox())!;
    const picked = (await selected.boundingBox())!;
    expect(Math.abs(picked.y - line.y)).toBeLessThan(line.height);

    const room = () =>
      selected.evaluate((el) => {
        const edge = (selector: string) =>
          document.querySelector(selector)!.getBoundingClientRect();
        const box = el.getBoundingClientRect();
        return {
          clearOfBar: box.top >= edge('.playback-controls-bar').bottom,
          clearOfPalette: box.bottom <= edge('.palette-sidebar').top,
        };
      });
    // Hide the note behind the bar, which sticks to the top of the page.
    await selected.evaluate((el) => {
      const bar = document.querySelector('.playback-controls-bar')!.getBoundingClientRect();
      window.scrollBy(0, el.getBoundingClientRect().top - bar.height + 40);
    });
    await expect.poll(room).toEqual({ clearOfBar: false, clearOfPalette: true });
    await page.getByRole('button', { name: 'Note palette' }).click();
    await expect.poll(room).toEqual({ clearOfBar: true, clearOfPalette: true });
  });

  // The staff's top moved from 40 to 0, and marks that assumed 40 landed below the line.
  for (const [name, rhythm] of [
    ['plain', 'D-T-__T-D---T---'.repeat(9)],
    ['with section repeats', `|: ${'D-T-__T-D---T---'.repeat(4)} :|x2 |: ${'D-K-__K-D---K---'.repeat(5)} :|x2`],
  ])
    test(`marks drawn while dragging sit on the line they point at (${name})`, async ({ page }) => {
      await page.goto(`/drums/?rhythm=${encodeURIComponent(rhythm)}`);
      const notes = page.locator('.vexflow-container .vf-stavenote');
      await expect(notes).toHaveCount(54, { timeout: 30_000 });

      // Synthetic drag events: Playwright's mouse drag carries no DataTransfer.
      const insertMarks = await page.evaluate(() => {
        const box = document.querySelector('.vexflow-container')!;
        const all = (selector: string) => [...box.querySelectorAll(selector)];
        const source = document.querySelector('[aria-label="Slap sixteenth"]')!;
        const dataTransfer = new DataTransfer();
        source.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer }));
        const found = [0, -1].map((at) => {
          const note = all('.vf-stavenote').at(at)!.getBoundingClientRect();
          const stave = all('.vf-stave').at(at)!.getBoundingClientRect();
          box.dispatchEvent(
            new DragEvent('dragover', {
              bubbles: true,
              cancelable: true,
              dataTransfer,
              clientX: note.left + 2,
              clientY: stave.top + stave.height / 2,
            })
          );
          const mark = box.querySelector('line.preview-note')?.getBoundingClientRect();
          return mark ? Math.round(mark.bottom - stave.bottom) : 'no mark';
        });
        source.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer }));
        return found;
      });
      // It ends just above the bottom line of the staff.
      expect(insertMarks).toEqual([-5, -5]);

      // Drag a selected note along its own line: the mark hangs the same way on every line.
      const staves = page.locator('.vexflow-container .vf-stave');
      const moveMarks: number[] = [];
      for (const [from, to, stave] of [
        [notes.nth(0), notes.nth(3), staves.first()],
        [notes.nth(-1), notes.nth(-4), staves.last()],
      ]) {
        await stave.scrollIntoViewIfNeeded();
        const [a, b, line] = [(await from.boundingBox())!, (await to.boundingBox())!, (await stave.boundingBox())!];
        const y = line.y + line.height / 2;
        await page.mouse.click(a.x + 6, y);
        await page.mouse.down();
        await page.mouse.move(b.x + 20, y, { steps: 6 });
        const mark = (await page.locator('line.drag-preview').boundingBox())!;
        moveMarks.push(Math.round(mark.y - line.y));
        await page.mouse.move(a.x + 6, y, { steps: 6 });
        await page.mouse.up();
      }
      expect(moveMarks[0]).toBe(moveMarks[1]);
    });

  test('phone: each line of the staff fills its box, with no gap above the notes', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    const rhythm = encodeURIComponent('|: D-T-__T-D---T--- :|x4 D---T---D---T---');
    await page.goto(`/drums/?rhythm=${rhythm}`);
    const staff = page.locator('.vexflow-container');
    await expect(staff.locator('.vf-stave')).toHaveCount(2, { timeout: 30_000 });
    const found = await staff.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const count = el.querySelector('.repeat-count-text')!.getBoundingClientRect();
      const drawing = el.querySelector('svg')!.getBoundingClientRect();
      return {
        scrolls: el.scrollWidth - el.clientWidth,
        ends: [...el.querySelectorAll('.vf-stave')].map((stave) =>
          Math.round(box.right - stave.getBoundingClientRect().right)
        ),
        countCutOff: count.top < drawing.top,
        blankAbove: count.top - box.top,
      };
    });
    expect(found).toMatchObject({ scrolls: 0, ends: [10, 10], countCutOff: false });
    expect(found.blankAbove).toBeLessThan(32);
  });

  // It lay over the only way into the palette, on every first visit.
  test('phone: the cookie banner leaves the Note palette button free', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/drums/?labs_preview_cookie_banner=1');
    const banner = page.getByRole('region', { name: 'Cookie consent' });
    const palette = page.getByRole('button', { name: 'Note palette' });
    await expect(banner).toBeVisible({ timeout: 15_000 });
    // A real click: it fails if the banner is on top.
    await palette.click();
    await expect(palette).toHaveAttribute('aria-expanded', 'true');
    await palette.click();
    const bottom = () =>
      page.locator('.palette-sidebar').evaluate((el) => el.getBoundingClientRect().bottom);
    await expect
      .poll(async () => (await bottom()) - (await banner.boundingBox())!.y)
      .toBeCloseTo(0, 0);
    await banner.getByRole('button', { name: 'Reject' }).click();
    await expect.poll(bottom).toBe(844);
  });

  // The page ended behind the banner, so the palette covered half of the last card for good.
  test('phone: the last card scrolls clear of the palette above the cookie banner', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/drums/?labs_preview_cookie_banner=1');
    await expect(
      page.getByRole('region', { name: 'Cookie consent' })
    ).toBeVisible({ timeout: 15_000 });
    const card = page.locator('.rhythm-info-card');
    await expect(card).toBeVisible({ timeout: 15_000 });
    const hidden = () =>
      page.evaluate(() => {
        window.scrollTo(0, document.documentElement.scrollHeight);
        const edge = (selector: string) =>
          document.querySelector(selector)!.getBoundingClientRect();
        return (
          edge('.rhythm-info-card').bottom - edge('.palette-sidebar').top
        );
      });
    await expect.poll(hidden).toBeLessThanOrEqual(0);
  });

  test('phone: tempo and meter open their pickers from the bar', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/drums/');
    const button = (name: string) =>
      page.getByRole('button', { name, exact: true });

    await button('Tempo, 120 bpm').click();
    await expectPolished(page, 'tempo picker');
    const strip = page.locator('.music-value-strip');
    await expectUnderStrip(page.locator('.music-value-picker'), strip);
    await button('100').click();
    await page.keyboard.press('Escape');
    await expect(button('Tempo, 100 bpm')).toBeVisible();

    await button('Meter, 4/4').click();
    await expectPolished(page, 'meter picker');
    await expectUnderStrip(page.locator('.music-value-picker'), strip);
    await button('7/8').click();
    await expect(page.getByText('Must add up to 7')).toBeInViewport();
    // The picker cropped its last rows inside a scrolling box of its own.
    const hidden = await page
      .locator('.shared-time-sig-dropdown')
      .evaluate((el) => el.scrollHeight - el.clientHeight);
    expect(hidden).toBeLessThanOrEqual(1);
    await button('12/8').click();
    const grouping = page.getByLabel('Beat grouping', { exact: true });
    // The red box once kept its reason to itself.
    await grouping.fill('3+3+3');
    await expect(page.getByText('Grouping must add up to 12')).toBeInViewport();
    await grouping.fill('6+6');
    await page.keyboard.press('Escape');
    await expect(button('Meter, 12/8, grouped 6+6')).toBeVisible();
  });

  test('phone: Load rhythm opens a list that fits, and stays readable', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/drums/');
    const load = page.getByRole('button', { name: 'Load rhythm' });
    await load.click();
    await expectPanelFitsAcross(page.locator('.rhythm-presets-menu'));
    await expectPolished(page, 'rhythm list');
    // Its hover fill once matched its text, so the open button read as blank.
    await expect
      .poll(() =>
        load.evaluate((el) => {
          const { color, backgroundColor } = getComputedStyle(el);
          return color === backgroundColor;
        })
      )
      .toBe(false);
  });

  test('phone: the rhythm tools behind ⋯ all work', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/drums/');
    const notation = page.locator('#rhythm-notation-input');
    const menu = page.getByRole('button', { name: 'More for this rhythm' });
    const more = async (name: string) => {
      await menu.click();
      await page.getByRole('menuitem', { name, exact: true }).click();
    };

    await menu.click();
    await expectPolished(page, 'rhythm menu');
    await page.keyboard.press('Escape');

    await more('Copy link');
    // Centred on the ⋯ button, it ran off the screen.
    await expectFitsAcross(page.locator('.share-feedback-toast'));

    await more('Download…');
    await expect(page.locator('.shared-export-panel')).toBeVisible();
    await expectPanelFitsAcross(page.locator('.shared-export-panel'));
    // The group's name touched the edge, and at 360px the buttons did on the other side.
    const insets = await page.locator('.shared-export-panel').evaluate((el) => {
      const frame = el.parentElement!.getBoundingClientRect();
      return [...el.children]
        .filter((row) => !row.matches('.shared-export-title'))
        .flatMap((row) => {
          const box = row.getBoundingClientRect();
          return [box.left - frame.left, frame.right - box.right];
        });
    });
    expect(Math.min(...insets)).toBeGreaterThanOrEqual(12);
    await page.keyboard.press('Escape');

    const before = await notation.inputValue();
    await more('Random rhythm');
    await expect(notation).not.toHaveValue(before);
    await more('Clear rhythm');
    await expect(notation).toHaveValue('');
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(notation).not.toHaveValue('');
  });
});
