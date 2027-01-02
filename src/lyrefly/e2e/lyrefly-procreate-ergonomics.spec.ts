import { expect, test } from '../../../e2e/labsTest';

/**
 * Procreate-migrator Studio ergonomics & Gallery handoff E2E:
 *  - Independent Pen vs Eraser brush size/opacity across `E`/`B` shortcuts and toolbar clicks
 *  - Cursor-anchored wheel zoom & View HUD (`zoom%`, `Flipped`, 1-tap reset)
 *  - Horizontal canvas flip (`H`), Alt momentary eyedropper, Tab clean-canvas toggle
 *  - StreamLine slider (0–100%) + 240px max brush size
 *  - Crisp Panels & Letters vector thumbnails inside LayersPopover
 *  - ColorDrop auto-routing onto Flats while active layer is Inks (Ref)
 *  - Gallery "Start comic from sketch" 1-click flow
 */
test.describe('Lyrefly Procreate Studio Ergonomics', () => {
  test('supports independent Pen/Eraser memory, horizontal flip, cursor zoom HUD, clean canvas, StreamLine, crisp vector thumbnails, and ColorDrop to Flats', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 1280, height: 820 });
    await page.goto('/lyrefly/#/sketch/new');
    await expect(page.getByTestId('lyrefly-canvas-loading')).toBeHidden({ timeout: 15_000 });
    const host = page.getByTestId('lyrefly-studio-canvas-host');
    await expect(host).toBeVisible({ timeout: 15_000 });
    const canvas = host.locator('canvas');
    await expect(canvas).toBeVisible();

    const sizeLabel = page.locator('.lyrefly-studio-rail__slider').first().locator('.lyrefly-studio-rail__label');
    const penInitialSize = await sizeLabel.innerText();

    // 1. Resting fit-to-view keeps View HUD completely hidden (zero resting chrome clutter).
    await expect(page.getByTestId('lyrefly-view-hud')).toBeHidden();

    // 2. Switch to Eraser via `E`, enlarge it dramatically, switch back to Pen via `B` -> Pen keeps its own size!
    await page.keyboard.press('e');
    await expect(page.getByTestId('lyrefly-studio-tool-eraser')).toHaveClass(/lyrefly-studio-tool--active/);
    for (let i = 0; i < 12; i += 1) await page.keyboard.press(']');
    const eraserResized = await sizeLabel.innerText();
    expect(eraserResized).not.toBe(penInitialSize);

    await page.keyboard.press('b');
    await expect(page.getByTestId('lyrefly-studio-tool-pen')).toHaveClass(/lyrefly-studio-tool--active/);
    await expect(sizeLabel).toHaveText(penInitialSize);

    // Toolbar Eraser button also restores the remembered enlarged Eraser size (does not reset to built-in default).
    await page.getByTestId('lyrefly-studio-tool-eraser').click();
    await expect(sizeLabel).toHaveText(eraserResized);
    await page.keyboard.press('b');

    // 2b. Focusing a left-rail range slider must NOT swallow studio tool shortcuts (E / B).
    const sizeRange = page.locator('.lyrefly-studio-rail input[type="range"]').first();
    await sizeRange.focus();
    await page.keyboard.press('e');
    await expect(page.getByTestId('lyrefly-studio-tool-eraser')).toHaveClass(/lyrefly-studio-tool--active/);
    await page.keyboard.press('b');
    await expect(page.getByTestId('lyrefly-studio-tool-pen')).toHaveClass(/lyrefly-studio-tool--active/);

    // 3. Alt hold activates momentary eyedropper and releases back to Pen.
    await page.keyboard.down('Alt');
    await expect(page.getByTestId('lyrefly-studio-tool-pen')).not.toHaveClass(/lyrefly-studio-tool--active/);
    await page.keyboard.up('Alt');
    await expect(page.getByTestId('lyrefly-studio-tool-pen')).toHaveClass(/lyrefly-studio-tool--active/);

    // 4. Horizontal flip (`H`) shows Flipped chip in View HUD; clicking it unflips cleanly.
    await page.keyboard.press('h');
    await expect(page.getByTestId('lyrefly-view-hud-flip')).toBeVisible();
    await page.getByTestId('lyrefly-view-hud-flip').click();
    await expect(page.getByTestId('lyrefly-view-hud-flip')).toBeHidden();

    // 5. Cursor wheel zoom reveals zoom % in View HUD and clicking it fits back to screen.
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.move(box!.x + box!.width * 0.6, box!.y + box!.height * 0.45);
    await page.mouse.wheel(0, -320);
    await expect(page.getByTestId('lyrefly-view-hud-zoom')).toBeVisible();
    await page.getByTestId('lyrefly-view-hud-zoom').click();
    await expect(page.getByTestId('lyrefly-view-hud')).toBeHidden();

    // 6. Clean canvas (`Tab` when canvas is focused) hides topbar & left rail and shows Show tools chip.
    await page.mouse.click(box!.x + box!.width * 0.2, box!.y + box!.height * 0.2);
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('lyrefly-clean-canvas-exit')).toBeVisible();
    await expect(page.locator('.lyrefly-studio-topbar')).toBeHidden();
    await page.getByTestId('lyrefly-clean-canvas-exit').click();
    await expect(page.getByTestId('lyrefly-clean-canvas-exit')).toBeHidden();
    await expect(page.locator('.lyrefly-studio-topbar')).toBeVisible();

    // 7. Brush Settings exposes Procreate-intuitive StreamLine slider (0–100%), Back-to-Brushes label, 240px max width, and zero horizontal overflow.
    await page.getByTestId('lyrefly-studio-tool-pen').click();
    await expect(page.getByTestId('lyrefly-brush-popover')).toBeVisible();
    await page.getByTestId('lyrefly-brush-feel-toggle').click();
    await expect(page.getByTestId('lyrefly-brush-feel-toggle')).toHaveText('Brushes');
    await expect(page.getByRole('slider', { name: 'StreamLine' })).toBeVisible();
    const brushPopoverOverflow = await page
      .getByTestId('lyrefly-brush-popover')
      .evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(brushPopoverOverflow, 'Brush settings popover must not overflow horizontally').toBeLessThanOrEqual(1);
    const maxWidthSlider = page.getByRole('slider', { name: 'Max width' });
    await expect(maxWidthSlider).toHaveAttribute('max', '240');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('lyrefly-brush-popover')).toBeHidden();

    // 8. Draw a thin ink stroke squarely on the centered page, add a 2x2 panel grid + speech bubble -> verify thumbnails!
    await page.mouse.move(box!.x + box!.width * 0.4, box!.y + box!.height * 0.34);
    await page.mouse.down();
    await page.mouse.move(box!.x + box!.width * 0.6, box!.y + box!.height * 0.58, { steps: 10 });
    await page.mouse.up();

    await page.getByTestId('lyrefly-studio-tool-panels').click();
    await expect(page.getByTestId('lyrefly-panels-letters-popover')).toBeVisible();
    await page.getByTestId('lyrefly-panel-preset-grid-4').click();
    await expect(page.getByTestId('lyrefly-panel-preset-grid-4')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('slider', { name: 'Panel gutter width' })).toBeVisible();
    await expect(page.getByRole('slider', { name: 'Panel border thickness' })).toBeVisible();
    await page.getByTestId('lyrefly-add-bubble-speech').click();
    await page.getByRole('button', { name: 'Done editing bubble' }).click();

    await page.getByTestId('lyrefly-studio-tool-layers').click();
    await expect(page.getByTestId('lyrefly-layers-popover')).toBeVisible();
    const thumbCounts = await page.evaluate(async () => {
      const countDarkPixels = async (testId: string): Promise<number> => {
        const img = document.querySelector<HTMLImageElement>(`[data-testid="${testId}"] .lyrefly-layer-thumb img`);
        if (!img?.src) return 0;
        const loaded = new Image();
        loaded.src = img.src;
        await loaded.decode();
        const c = document.createElement('canvas');
        c.width = loaded.naturalWidth;
        c.height = loaded.naturalHeight;
        const ctx = c.getContext('2d');
        if (!ctx) return 0;
        ctx.drawImage(loaded, 0, 0);
        const data = ctx.getImageData(0, 0, c.width, c.height).data;
        let dark = 0;
        for (let i = 0; i < data.length; i += 4) {
          if ((data[i + 3] ?? 0) > 40 && (data[i] ?? 255) < 120) dark += 1;
        }
        return dark;
      };
      return {
        inks: await countDarkPixels('lyrefly-layer-row-layer-inks'),
        panels: await countDarkPixels('lyrefly-layer-row-layer-panels'),
        letters: await countDarkPixels('lyrefly-layer-row-layer-letters'),
      };
    });
    expect(thumbCounts.inks, 'Inks thumbnail must remain visible even for a single fine stroke').toBeGreaterThan(4);
    expect(thumbCounts.panels, 'Panels thumbnail must show crisp visible borders').toBeGreaterThan(20);
    expect(thumbCounts.letters, 'Letters thumbnail must show crisp visible speech bubble').toBeGreaterThan(8);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('lyrefly-layers-popover')).toBeHidden();

    // 9. Quick ColorDrop while on Inks (Ref) auto-routes AND actually commits pink pixels onto Flats!
    await page.getByTestId('lyrefly-studio-color-dot').click();
    await expect(page.getByTestId('lyrefly-palette-popover')).toBeVisible();
    const hexInput = page.getByRole('textbox', { name: 'Hex color' });
    await hexInput.fill('#ff3b7f');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('lyrefly-palette-popover')).toBeHidden();

    await page.getByTestId('lyrefly-studio-tool-layers').click();
    await expect(page.getByTestId('lyrefly-layers-popover')).toBeVisible();
    await page.getByTestId('lyrefly-layer-row-layer-inks').click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('lyrefly-layers-popover')).toBeHidden();
    const dotBox = await page.getByTestId('lyrefly-studio-color-dot').boundingBox();
    expect(dotBox).not.toBeNull();
    await page.mouse.move(dotBox!.x + dotBox!.width * 0.5, dotBox!.y + dotBox!.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(box!.x + box!.width * 0.5, box!.y + box!.height * 0.5, { steps: 10 });
    await expect(page.getByTestId('lyrefly-colordrop-hud')).toBeVisible({ timeout: 5000 });
    await page.mouse.up();
    await expect(page.getByTestId('lyrefly-colordrop-hud')).toBeHidden();

    // Poll canvas until async ColorDrop commit renders pink pixels onto Flats.
    await expect
      .poll(
        async () => {
          await page.getByTestId('lyrefly-studio-tool-layers').click();
          await expect(page.getByTestId('lyrefly-layers-popover')).toBeVisible();
          const pinkPixels = await page.evaluate(async () => {
            const img = document.querySelector<HTMLImageElement>(
              '[data-testid="lyrefly-layer-row-layer-flats"] .lyrefly-layer-thumb img',
            );
            if (!img?.src) return 0;
            const loaded = new Image();
            loaded.src = img.src;
            await loaded.decode();
            const c = document.createElement('canvas');
            c.width = loaded.naturalWidth;
            c.height = loaded.naturalHeight;
            const ctx = c.getContext('2d');
            if (!ctx) return 0;
            ctx.drawImage(loaded, 0, 0);
            const data = ctx.getImageData(0, 0, c.width, c.height).data;
            let count = 0;
            for (let i = 0; i < data.length; i += 4) {
              if ((data[i + 3] ?? 0) > 100 && (data[i] ?? 0) > 190 && (data[i + 1] ?? 255) < 120) count += 1;
            }
            return count;
          });
          await page.keyboard.press('Escape');
          await expect(page.getByTestId('lyrefly-layers-popover')).toBeHidden();
          return pinkPixels;
        },
        { timeout: 10_000, message: 'Quick ColorDrop must commit visible pink pixels onto Flats' },
      )
      .toBeGreaterThan(20);
  });

  test('starts a new comic from a sketch and keeps empty Script editor clicks focused inside ProseMirror', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.goto('/lyrefly/#/gallery');
    await expect(page.getByTestId('lyrefly-showcase')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('lyrefly-quick-sketch-btn').click();
    await expect(page.getByTestId('lyrefly-canvas-loading')).toBeHidden({ timeout: 15_000 });
    const host = page.getByTestId('lyrefly-studio-canvas-host');
    await expect(host).toBeVisible({ timeout: 15_000 });
    const box = await host.locator('canvas').boundingBox();
    expect(box).not.toBeNull();
    // Draw a stroke so the sketch has visible art and saves cleanly.
    await page.mouse.move(box!.x + box!.width * 0.4, box!.y + box!.height * 0.4);
    await page.mouse.down();
    await page.mouse.move(box!.x + box!.width * 0.6, box!.y + box!.height * 0.5, { steps: 6 });
    await page.mouse.up();

    // Return to gallery shelf and promote the sketch into a new comic via the calm `...` menu.
    await page.getByTestId('lyrefly-studio-back-shelf').click();
    await expect(page.getByTestId('lyrefly-showcase')).toBeVisible({ timeout: 15_000 });
    const sketchMenuBtn = page.locator('[data-testid^="lyrefly-sketch-menu-"]').first();
    await expect(sketchMenuBtn).toBeVisible({ timeout: 10_000 });
    await sketchMenuBtn.click();
    await page.getByRole('menuitem', { name: 'Start comic from sketch' }).click();

    // Lands directly in Drawing Studio on the newly created comic page!
    await expect(page.getByTestId('lyrefly-drawing-studio')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('lyrefly-studio-page-pill')).toContainText('1/1');

    // Clicking empty lower space in the Script editor focuses ProseMirror so typing `h` does not flip the canvas.
    await page.getByTestId('lyrefly-studio-drawer-script-btn').click();
    await page.getByTestId('lyrefly-script-drawer-edit-tab').click();
    const editorBox = await page
      .locator('.lyrefly-drawer-script-editor .lyrefly-script-rich-editor')
      .boundingBox();
    expect(editorBox).not.toBeNull();
    await page.mouse.click(editorBox!.x + editorBox!.width * 0.5, editorBox!.y + editorBox!.height - 14);
    await page.keyboard.type('hello');
    await expect(page.getByTestId('lyrefly-view-hud-flip')).toBeHidden();
    const focusedInProse = await page
      .locator('.lyrefly-drawer-script-editor .ProseMirror')
      .evaluate((el) => el === document.activeElement || el.contains(document.activeElement));
    expect(focusedInProse, 'Clicking lower empty area in Script editor must focus ProseMirror').toBe(true);
  });
});
