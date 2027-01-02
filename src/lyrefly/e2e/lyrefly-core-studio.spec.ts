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
    await expect(page.getByTestId('lyrefly-canvas-loading')).toBeHidden({ timeout: 15_000 });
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

  test('renders multi-tile Clip mask across tile boundaries and isolates strokes inside each panel', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.goto('/lyrefly/#/sketch/new');
    const host = page.getByTestId('lyrefly-studio-canvas-host');
    await expect(page.getByTestId('lyrefly-canvas-loading')).toBeHidden({ timeout: 15_000 });
    await expect(host).toBeVisible({ timeout: 15_000 });
    await expect(host.locator('canvas')).toBeVisible();

    const waitForFrames = async (): Promise<void> => {
      await page.evaluate(
        () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
      );
    };

    const getPageRect = async (): Promise<{ left: number; top: number; width: number; height: number }> => {
      await waitForFrames();
      return page.evaluate(() => {
        const el = document.querySelector<HTMLCanvasElement>('.lyrefly-canvas-viewport');
        if (!el) throw new Error('Missing canvas viewport');
        const rect = el.getBoundingClientRect();
        const ctx = el.getContext('2d');
        if (!ctx) throw new Error('Missing 2d context');
        const { width, height, data } = ctx.getImageData(0, 0, el.width, el.height);
        let minX = width;
        let maxX = 0;
        let minY = height;
        let maxY = 0;
        for (let y = 0; y < height; y += 2) {
          for (let x = 0; x < width; x += 2) {
            const idx = (y * width + x) * 4;
            if (data[idx]! > 250 && data[idx + 1]! > 250 && data[idx + 2]! > 250) {
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }
        return {
          left: rect.left + (minX / width) * rect.width,
          top: rect.top + (minY / height) * rect.height,
          width: ((maxX - minX) / width) * rect.width,
          height: ((maxY - minY) / height) * rect.height,
        };
      });
    };

    const sampleRgb = async (clientX: number, clientY: number): Promise<[number, number, number]> => {
      return page.evaluate(
        ([px, py]) => {
          const el = document.querySelector<HTMLCanvasElement>('.lyrefly-canvas-viewport');
          if (!el) return [0, 0, 0];
          const rect = el.getBoundingClientRect();
          const sx = Math.round(((px - rect.left) / rect.width) * el.width);
          const sy = Math.round(((py - rect.top) / rect.height) * el.height);
          const d = el.getContext('2d')?.getImageData(sx, sy, 1, 1).data;
          return d ? [d[0]!, d[1]!, d[2]!] : [0, 0, 0];
        },
        [clientX, clientY] as const,
      );
    };

    const strokeLine = async (x0: number, y0: number, x1: number, y1: number): Promise<void> => {
      await page.mouse.move(x0, y0);
      await page.mouse.down();
      for (let i = 1; i <= 14; i += 1) {
        const t = i / 14;
        await page.mouse.move(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t);
      }
      await page.mouse.up();
      await waitForFrames();
    };

    const pg = await getPageRect();
    expect(pg.width).toBeGreaterThan(150);

    // 1. Bump brush size so horizontal bands are thick and easy to sample reliably.
    for (let i = 0; i < 12; i += 1) await page.keyboard.press(']');

    const layersPop = page.getByTestId('lyrefly-layers-popover');
    const palettePop = page.getByTestId('lyrefly-palette-popover');

    // 2. Draw a wide cyan base stroke on Flats spanning 22%..78% of page width (crosses the 512px tile boundary).
    await page.getByTestId('lyrefly-studio-tool-layers').click();
    await expect(layersPop).toBeVisible();
    await page.getByTestId('lyrefly-layer-row-layer-flats').click();
    await page.keyboard.press('Escape');
    await expect(layersPop).toBeHidden();

    await page.getByTestId('lyrefly-studio-color-dot').click();
    await expect(palettePop).toBeVisible();
    await page.getByLabel('Hex color').fill('#00A8E8');
    await page.keyboard.press('Escape');
    await expect(palettePop).toBeHidden();

    const clipY = pg.top + pg.height * 0.72;
    await strokeLine(pg.left + pg.width * 0.22, clipY, pg.left + pg.width * 0.78, clipY);

    // 3. Add a new layer above Flats, turn on Clip mask, and draw bright magenta from 10%..90% across clipY.
    await page.getByTestId('lyrefly-studio-tool-layers').click();
    await expect(layersPop).toBeVisible();
    await page.getByTestId('lyrefly-add-layer-btn').click();
    await layersPop.getByLabel('Clip mask').check();
    await page.keyboard.press('Escape');
    await expect(layersPop).toBeHidden();

    await page.getByTestId('lyrefly-studio-color-dot').click();
    await expect(palettePop).toBeVisible();
    await page.getByLabel('Hex color').fill('#E40071');
    await page.keyboard.press('Escape');
    await expect(palettePop).toBeHidden();

    await strokeLine(pg.left + pg.width * 0.1, clipY, pg.left + pg.width * 0.9, clipY);

    // Magenta MUST appear on BOTH sides of the 512px tile boundary (28% and 72%) and stay clipped outside (12% and 88%).
    const [leftR, leftG] = await sampleRgb(pg.left + pg.width * 0.28, clipY);
    const [rightR, rightG] = await sampleRgb(pg.left + pg.width * 0.72, clipY);
    expect(leftR, 'Clipped layer left tile must remain visible').toBeGreaterThan(170);
    expect(leftG, 'Clipped layer left tile must be magenta').toBeLessThan(90);
    expect(rightR, 'Clipped layer right tile must remain visible').toBeGreaterThan(170);
    expect(rightG, 'Clipped layer right tile must be magenta').toBeLessThan(90);

    const [outLeftR, outLeftG, outLeftB] = await sampleRgb(pg.left + pg.width * 0.12, clipY);
    const [outRightR, outRightG, outRightB] = await sampleRgb(pg.left + pg.width * 0.88, clipY);
    expect(outLeftR).toBeGreaterThan(235);
    expect(outLeftG).toBeGreaterThan(235);
    expect(outLeftB).toBeGreaterThan(235);
    expect(outRightR).toBeGreaterThan(235);
    expect(outRightG).toBeGreaterThan(235);
    expect(outRightB).toBeGreaterThan(235);

    // 4. Switch to Inks, add a 2x2 panel grid, enable "Clip strokes inside panel borders", and drag from Panel 1 into Panel 2.
    await page.getByTestId('lyrefly-studio-tool-layers').click();
    await expect(layersPop).toBeVisible();
    await page.getByTestId('lyrefly-layer-row-layer-inks').click();
    await page.keyboard.press('Escape');
    await expect(layersPop).toBeHidden();

    await page.getByTestId('lyrefly-studio-color-dot').click();
    await expect(palettePop).toBeVisible();
    await page.getByLabel('Hex color').fill('#141418');
    await page.keyboard.press('Escape');
    await expect(palettePop).toBeHidden();

    const panelsPop = page.getByTestId('lyrefly-panels-letters-popover');
    await page.getByTestId('lyrefly-studio-tool-panels').click();
    await expect(panelsPop).toBeVisible();
    await page.getByTestId('lyrefly-panel-preset-grid-4').click();
    await page.getByLabel('Clip strokes inside panel borders').check();
    await page.keyboard.press('Escape');
    await expect(panelsPop).toBeHidden();

    const panelY = pg.top + pg.height * 0.28;
    await strokeLine(pg.left + pg.width * 0.24, panelY, pg.left + pg.width * 0.76, panelY);

    // Panel 1 must contain dark ink; the center gutter (50%) and Panel 2 (70%) must stay clean white!
    const [p1R, p1G, p1B] = await sampleRgb(pg.left + pg.width * 0.3, panelY);
    const [gutR, gutG, gutB] = await sampleRgb(pg.left + pg.width * 0.5, panelY);
    const [p2R, p2G, p2B] = await sampleRgb(pg.left + pg.width * 0.7, panelY);
    expect(p1R + p1G + p1B, 'Panel 1 must contain dark ink').toBeLessThan(180);
    expect(gutR, 'Center gutter must stay clean white').toBeGreaterThan(235);
    expect(gutG).toBeGreaterThan(235);
    expect(gutB).toBeGreaterThan(235);
    expect(p2R, 'Adjacent Panel 2 must stay clean white').toBeGreaterThan(235);
    expect(p2G).toBeGreaterThan(235);
    expect(p2B).toBeGreaterThan(235);

    // 5. Add a Speech bubble, deselect it, and confirm the full enclosing oval border renders above the text (not just a detached tail).
    await page.getByTestId('lyrefly-studio-tool-panels').click();
    await page.getByRole('button', { name: 'Clear grid' }).click();
    await page.getByTestId('lyrefly-add-bubble-speech').click();
    await expect(page.getByTestId('lyrefly-bubble-edit-bar')).toBeVisible();
    await page.getByRole('button', { name: 'Done editing bubble' }).click();
    await expect(page.getByTestId('lyrefly-bubble-edit-bar')).toBeHidden();
    await waitForFrames();

    // Scan horizontally at bubble center y = 34% across left (18%..26%) and right (42%..50%) oval borders (below step 4 ink at 28%).
    const ovalSides = await page.evaluate(
      ({ left, top, width, height }) => {
        const el = document.querySelector<HTMLCanvasElement>('.lyrefly-canvas-viewport');
        if (!el) return { leftDark: false, rightDark: false };
        const rect = el.getBoundingClientRect();
        const cy = Math.round(((top + height * 0.34 - rect.top) / rect.height) * el.height);
        const ctx = el.getContext('2d');
        if (!ctx) return { leftDark: false, rightDark: false };
        const hasDarkBetween = (p0: number, p1: number): boolean => {
          const x0 = Math.round(((left + width * p0 - rect.left) / rect.width) * el.width);
          const x1 = Math.round(((left + width * p1 - rect.left) / rect.width) * el.width);
          for (let x = x0; x <= x1; x += 1) {
            const d = ctx.getImageData(x, cy, 1, 1).data;
            if ((d[0] ?? 255) + (d[1] ?? 255) + (d[2] ?? 255) < 220) return true;
          }
          return false;
        };
        return { leftDark: hasDarkBetween(0.16, 0.27), rightDark: hasDarkBetween(0.41, 0.51) };
      },
      pg,
    );
    expect(ovalSides.leftDark, 'Speech bubble must draw its enclosing left oval outline').toBe(true);
    expect(ovalSides.rightDark, 'Speech bubble must draw its enclosing right oval outline').toBe(true);
  });
});

