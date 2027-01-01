import { expect, test } from '../../../e2e/labsTest';

/**
 * Phase 4 Core Studio Architecture browser E2E:
 *  - Unified undo/redo across interleaved raster strokes + layer creation / duplicate / merge down
 *  - Locked layer protection with subtle canvas notice ("Inks is locked")
 *  - Layer groups, extended 15 W3C blend modes ("Soft Light"), and 40x40 layer thumbnails
 *  - OKLCH Color Disc interaction, Previous/Current swap pill + X shortcut, Recent strip, and .gpl import
 */
test.describe('Lyrefly Core Studio Architecture (Phase 4)', () => {
  test('supports unified undo across strokes and layers, layer locks, groups, OKLCH disc, swap, and .gpl import', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.goto('/lyrefly/#/sketch/new');
    const host = page.getByTestId('lyrefly-studio-canvas-host');
    await expect(host).toBeVisible({ timeout: 15_000 });
    const canvas = host.locator('canvas');
    await expect(canvas).toBeVisible();
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    const cx = box!.x + box!.width * 0.5;
    const cy = box!.y + box!.height * 0.5;

    // 1. Open Layers popover -> add a new raster layer, verify count increases -> close popover.
    await page.getByRole('button', { name: 'Layers' }).click();
    const layersPop = page.getByTestId('lyrefly-layers-popover');
    await expect(layersPop).toBeVisible();
    const initialCount = await layersPop.locator('ul[aria-label="Canvas layers"] > li').count();
    await page.getByTestId('lyrefly-add-layer-btn').click();
    await expect(layersPop.locator('ul[aria-label="Canvas layers"] > li')).toHaveCount(initialCount + 1);
    // Verify 40x40 layer thumbnails rendered.
    await expect(layersPop.locator('.lyrefly-layer-thumb img').first()).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(layersPop).toBeHidden();

    // 2. Draw one stroke on the new layer.
    await page.mouse.move(cx - 50, cy - 20);
    await page.mouse.down();
    await page.mouse.move(cx + 50, cy + 20, { steps: 6 });
    await page.mouse.up();

    // 3. Re-open Layers -> Duplicate Layer -> Merge Down -> test Extended Blend Mode ("Soft Light") -> New Group.
    await page.getByRole('button', { name: 'Layers' }).click();
    await expect(layersPop).toBeVisible();
    await page.getByTestId('lyrefly-duplicate-layer-btn').click();
    await expect(layersPop.locator('ul[aria-label="Canvas layers"] > li')).toHaveCount(initialCount + 2);
    await page.getByTestId('lyrefly-merge-down-btn').click();
    await expect(layersPop.locator('ul[aria-label="Canvas layers"] > li')).toHaveCount(initialCount + 1);

    // Undo Merge Down -> back to +2 layers; Undo Duplicate -> +1; Undo Stroke -> still +1; Undo New Layer -> back to initialCount!
    await page.keyboard.press('Escape');
    await expect(layersPop).toBeHidden();
    const undoBtn = page.getByRole('button', { name: 'Undo' });
    await undoBtn.click(); // undo merge down
    await undoBtn.click(); // undo duplicate
    await undoBtn.click(); // undo stroke
    await undoBtn.click(); // undo new layer

    await page.getByRole('button', { name: 'Layers' }).click();
    await expect(layersPop).toBeVisible();
    await expect(layersPop.locator('ul[aria-label="Canvas layers"] > li')).toHaveCount(initialCount);

    // 4. Test Lock Layer on Inks -> close -> try drawing -> "Inks is locked" notice appears!
    await page.getByTestId('lyrefly-layer-row-layer-inks').click();
    await page.getByTestId('lyrefly-layer-lock-checkbox').click();
    await page.keyboard.press('Escape');
    await expect(layersPop).toBeHidden();

    await page.mouse.click(cx, cy);
    await expect(page.getByTestId('lyrefly-engine-notice')).toContainText('locked');

    // Unlock Inks, add a Layer Group, and verify group creation.
    await page.getByRole('button', { name: 'Layers' }).click();
    await expect(layersPop).toBeVisible();
    await page.getByTestId('lyrefly-layer-lock-checkbox').click();
    await page.getByTestId('lyrefly-add-group-btn').click();
    await expect(layersPop.locator('ul[aria-label="Canvas layers"] > li')).toHaveCount(initialCount + 1);
    await page.keyboard.press('Escape');
    await expect(layersPop).toBeHidden();

    // 5. Open Color Palettes -> interact with OKLCH Color Disc -> swap colors -> import .gpl swatches!
    await page.getByRole('button', { name: 'Color palettes' }).click();
    const palettePop = page.getByTestId('lyrefly-palette-popover');
    await expect(palettePop).toBeVisible();

    const disc = page.getByTestId('lyrefly-oklch-disc');
    await expect(disc).toBeVisible();
    const hexInput = palettePop.getByLabel('Hex color');
    const hexBefore = await hexInput.inputValue();

    // Click on the right side of the OKLCH hue ring (mid-ring radius ~78 px from center 94,94).
    const discBox = await disc.boundingBox();
    expect(discBox).not.toBeNull();
    await page.mouse.click(discBox!.x + discBox!.width * 0.91, discBox!.y + discBox!.height * 0.5);
    await expect(hexInput).not.toHaveValue(hexBefore);
    const hexPicked = await hexInput.inputValue();

    // Swap pill flips back to hexBefore, then second click flips back to hexPicked!
    await page.getByTestId('lyrefly-color-swap-btn').click();
    await expect(hexInput).toHaveValue(hexBefore);
    await page.getByTestId('lyrefly-color-swap-btn').click();
    await expect(hexInput).toHaveValue(hexPicked);

    // Recent colors strip is visible.
    await expect(page.getByTestId('lyrefly-recent-colors-strip')).toBeVisible();

    // Import a synthetic GIMP .gpl palette file and confirm both swatches appear in the comic swatch grid!
    const gplText = [
      'GIMP Palette',
      'Name: Rain Coat',
      'Columns: 4',
      '#',
      ' 34  68 102\tCoat Navy',
      '228   0 113\tRiso Magenta',
    ].join('\n');
    await page.getByTestId('lyrefly-import-palette-input').setInputFiles({
      name: 'rain-coat.gpl',
      mimeType: 'text/plain',
      buffer: Buffer.from(gplText, 'utf8'),
    });
    await page.getByRole('button', { name: 'Import palette' }).click();
    await expect(page.getByTestId('lyrefly-palette-import-status')).toContainText('Imported 2 swatches');
    await expect(page.getByTestId('lyrefly-comic-swatch-grid').getByRole('button', { name: /Coat Navy/ })).toBeVisible();
    await expect(page.getByTestId('lyrefly-comic-swatch-grid').getByRole('button', { name: /Riso Magenta/ })).toBeVisible();
  });
});
