import { expect, test } from '../labsTest';

const SEEDED_PROJECT_ID = 'e2e00000-0000-4000-8000-00000e2e0001';

test.describe('Lyrefly 2.0 Drawing Studio & Shelf', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/lyrefly/?e2eSeed=1');
    await expect(page).toHaveTitle(/Lyrefly/i);
    await expect(page.getByTestId('lyrefly-app')).toBeVisible();
    await expect(page.getByTestId('lyrefly-showcase')).toBeVisible({ timeout: 15_000 });
  });

  test('Shelf displays all comics immediately without hidden-unfinished gates or tracker tabs', async ({ page }) => {
    await expect(page.getByTestId(`lyrefly-comic-card-${SEEDED_PROJECT_ID}`)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('lyrefly-workbench-tab')).toHaveCount(0);
    await expect(page.getByTestId('lyrefly-quick-sketch-btn')).toBeVisible();
    await expect(page.getByTestId('lyrefly-brand-kits-btn')).toBeVisible();
  });

  test('creates a new comic and opens straight to the full-bleed Drawing Studio canvas', async ({ page }) => {
    await page.getByTestId('lyrefly-new-comic-btn').click();
    await expect(page.getByTestId('lyrefly-new-comic-dialog')).toBeVisible();
    await page.getByTestId('lyrefly-new-comic-title-input').locator('input').fill('Rain Study #1');
    await page.getByTestId('lyrefly-create-comic-submit').click();

    await expect(page).toHaveURL(/#\/draw\//, { timeout: 15_000 });
    await expect(page.getByTestId('lyrefly-drawing-studio')).toBeVisible({ timeout: 15_000 });
    const host = page.getByTestId('lyrefly-studio-canvas-host');
    await expect(host).toBeVisible();

    // Draw a Pentel stroke on the canvas and confirm Undo becomes enabled.
    const box = await host.boundingBox();
    expect(box).not.toBeNull();
    const cx = box!.x + box!.width * 0.5;
    const cy = box!.y + box!.height * 0.5;
    await page.mouse.move(cx - 40, cy - 20);
    await page.mouse.down();
    await page.mouse.move(cx + 40, cy + 25, { steps: 6 });
    await page.mouse.up();

    const undoBtn = page.getByTestId('lyrefly-studio-undo-btn');
    await expect(undoBtn).toBeEnabled({ timeout: 5_000 });
    // Regression check: wait past the 650ms Dexie autosave cycle and confirm
    // autosaving project.updatedAt does NOT reload the canvas or wipe undo history.
    await page.waitForTimeout(950);
    await expect(undoBtn).toBeEnabled();
    await undoBtn.click();
    await expect(page.getByTestId('lyrefly-studio-redo-btn')).toBeEnabled();
  });

  test('supports Pentel Feel Lab, Comic Flatting, Panel Grid, Script-to-Bubble, and Book Preview', async ({ page }) => {
    await page.getByTestId(`lyrefly-comic-card-${SEEDED_PROJECT_ID}`).click();
    await expect(page.getByTestId('lyrefly-drawing-studio')).toBeVisible({ timeout: 15_000 });

    // Open Pentel Feel Lab popover.
    await page.getByTestId('lyrefly-studio-tool-pen').click();
    await expect(page.getByTestId('lyrefly-brush-popover')).toBeVisible();
    await page.getByTestId('lyrefly-brush-feel-toggle').click();
    await expect(page.getByTestId('lyrefly-brush-feel-lab')).toBeVisible();
    await page.keyboard.press('Escape');

    // Open Comic Flatting popover and pick Smart Bucket.
    await page.getByTestId('lyrefly-studio-tool-flat').click();
    await expect(page.getByTestId('lyrefly-flatting-popover')).toBeVisible();
    await page.getByTestId('lyrefly-tool-bucket').click();
    await page.keyboard.press('Escape');

    // Apply 2x2 comic panel grid and add a speech bubble.
    await page.getByTestId('lyrefly-studio-tool-panels').click();
    await expect(page.getByTestId('lyrefly-panels-letters-popover')).toBeVisible();
    await page.getByTestId('lyrefly-panel-preset-grid-4').click();
    await page.getByTestId('lyrefly-add-bubble-speech').click();
    await expect(page.getByTestId('lyrefly-selected-bubble-editor')).toBeVisible();
    await page.keyboard.press('Escape');

    // Open Script drawer and verify seeded dialogue can drop straight onto the page.
    await page.getByTestId('lyrefly-studio-drawer-script-btn').click();
    await expect(page.getByTestId('lyrefly-studio-drawer-script')).toBeVisible();
    const dropBtns = page.locator('[data-testid^="lyrefly-drop-bubble-"]');
    expect(await dropBtns.count()).toBeGreaterThan(0);
    await dropBtns.first().click();

    // Open Page Filmstrip and launch Book Preview.
    await page.getByTestId('lyrefly-studio-page-pill').click();
    await expect(page.getByTestId('lyrefly-page-filmstrip')).toBeVisible();
    await page.getByTestId('lyrefly-filmstrip-book-preview').click();
    await expect(page.getByTestId('lyrefly-book-preview-dialog')).toBeVisible({ timeout: 15_000 });
  });

  test('Quick Sketch opens a blank canvas in 1 tap and Phone Pocket Sketchpad fits 390px', async ({ page }) => {
    await page.getByTestId('lyrefly-quick-sketch-btn').click();
    await expect(page).toHaveURL(/#\/sketch\//, { timeout: 15_000 });
    await expect(page.getByTestId('lyrefly-drawing-studio')).toBeVisible();

    // Verify phone pocket mode at 390px has 1-thumb bar and zero horizontal overflow.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/lyrefly/#/pocket');
    await expect(page.getByTestId('lyrefly-pocket-bar')).toBeVisible({ timeout: 15_000 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflow).toBe(false);
  });

  test('legacy routes open Brand Kits and Script drawer seamlessly', async ({ page }) => {
    await page.goto('/lyrefly/?e2eSeed=1#/accounts');
    await expect(page.getByTestId('lyrefly-brand-kits-sheet')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('lyrefly-new-brand-input').locator('input').fill('Slant of Rain');
    await page.getByTestId('lyrefly-create-brand-btn').click();
    await expect(
      page.getByTestId('lyrefly-brand-kits-sheet').getByRole('heading', { name: 'Slant of Rain' }),
    ).toBeVisible();

    await page.goto(`/lyrefly/?e2eSeed=1#/project/${SEEDED_PROJECT_ID}/script`);
    await expect(page.getByTestId('lyrefly-drawing-studio')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('lyrefly-studio-drawer-script')).toBeVisible();
  });
});
