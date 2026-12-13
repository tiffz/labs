import { test, expect } from '../labsTest';
import { runHorizontalScrollHeuristicInBrowser } from '../helpers/horizontalScrollHeuristic';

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

  test('360px phone with touch: the seven edit icons share one row', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 360, height: 800 },
      hasTouch: true,
      isMobile: true,
    });
    const page = await context.newPage();
    await page.goto('/drums/');
    const icons = page.locator('.icon-button-group .icon-button');
    await expect(icons.first()).toBeVisible({ timeout: 15_000 });
    const tops = await icons.evaluateAll((els) =>
      els.map((el) => Math.round(el.getBoundingClientRect().top))
    );
    expect(tops.length).toBe(7);
    // The trash icon wrapped to a row of its own at 44px each.
    expect(new Set(tops).size, JSON.stringify(tops)).toBe(1);
    const sizes = await icons.evaluateAll((els) =>
      els.map((el) => el.getBoundingClientRect().height)
    );
    for (const h of sizes) expect(h).toBeGreaterThanOrEqual(24);
    await context.close();
  });
});
