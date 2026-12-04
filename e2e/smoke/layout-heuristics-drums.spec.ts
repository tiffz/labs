import { test, expect } from '../labsTest';
import { runHorizontalScrollHeuristicInBrowser } from '../helpers/horizontalScrollHeuristic';

test.describe('Drums layout heuristics', () => {
  test('main has no horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/drums/');
    await expect(page.getByRole('heading', { name: 'Darbuka Rhythm Trainer' })).toBeVisible({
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
    await expect(page.getByRole('heading', { name: 'Darbuka Rhythm Trainer' })).toBeVisible({
      timeout: 15_000,
    });

    const result = await page.evaluate(runHorizontalScrollHeuristicInBrowser, {
      rootSelector: 'main#main, #root',
    });
    expect(result.ok, result.ok ? '' : JSON.stringify(result)).toBe(true);
  });

  // docs/RESPONSIVE_DESIGN.md § Tool palettes become bottom sheets. Stacked below the page, the
  // palette sat a full screen under the staff it edits.
  test('phone: palette is a bottom sheet that leaves the staff in view', async ({ page }) => {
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
    await page.locator('.palette-button-simple:not([disabled])').first().click();
    await expect(notation).not.toHaveValue(before);
  });

  test('desktop: palette stays a sidebar with no sheet toggle', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/drums/');
    await expect(page.getByRole('heading', { name: 'Darbuka Rhythm Trainer' })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByRole('button', { name: 'Note palette' })).toBeHidden();
    await expect(page.locator('.palette-button-simple').first()).toBeVisible();
  });
});
