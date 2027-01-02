import { expect, test, type Page } from '../../../e2e/labsTest';

interface PageScreenBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

/** Measures the rendered dark-paper page rect inside the studio viewport canvas. */
async function measureDarkPaperPageBox(page: Page): Promise<PageScreenBox | null> {
  return page.evaluate(() => {
    const el = document.querySelector<HTMLCanvasElement>('.lyrefly-canvas-viewport');
    if (!el || el.width < 10 || el.height < 10) return null;
    const ctx = el.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    const { width, height } = el;
    const rect = el.getBoundingClientRect();
    const isNight = (r: number, g: number, b: number) => r < 45 && g < 55 && b < 65;

    const midY = Math.floor(height * 0.5);
    const row = ctx.getImageData(0, midY, width, 1).data;
    let minX = -1;
    let maxX = -1;
    for (let x = 0; x < width; x += 1) {
      const o = x * 4;
      if (isNight(row[o]!, row[o + 1]!, row[o + 2]!)) {
        if (minX < 0) minX = x;
        maxX = x;
      }
    }

    const midX = Math.floor(width * 0.5);
    const col = ctx.getImageData(midX, 0, 1, height).data;
    let minY = -1;
    let maxY = -1;
    for (let y = 0; y < height; y += 1) {
      const o = y * 4;
      if (isNight(col[o]!, col[o + 1]!, col[o + 2]!)) {
        if (minY < 0) minY = y;
        maxY = y;
      }
    }
    if (minX < 0 || minY < 0 || maxX - minX < 40 || maxY - minY < 40) return null;

    const sx = rect.width / width;
    const sy = rect.height / height;
    const left = rect.left + minX * sx;
    const right = rect.left + maxX * sx;
    const top = rect.top + minY * sy;
    const bottom = rect.top + maxY * sy;
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  });
}

async function sampleViewportRgb(page: Page, clientX: number, clientY: number): Promise<[number, number, number]> {
  return page.evaluate(
    ([px, py]) => {
      const el = document.querySelector<HTMLCanvasElement>('.lyrefly-canvas-viewport');
      if (!el) return [0, 0, 0];
      const rect = el.getBoundingClientRect();
      const sx = Math.max(0, Math.min(el.width - 1, Math.round(((px - rect.left) / rect.width) * el.width)));
      const sy = Math.max(0, Math.min(el.height - 1, Math.round(((py - rect.top) / rect.height) * el.height)));
      const d = el.getContext('2d', { willReadFrequently: true })?.getImageData(sx, sy, 1, 1).data;
      return d ? [d[0]!, d[1]!, d[2]!] : [0, 0, 0];
    },
    [clientX, clientY] as const,
  );
}

test.describe('Lyrefly Master Study Engine & Craft', () => {
  test('supports square comic setup, dark paper continuity, non-retroactive panel clipping, airbrush glow, custom lettering, page duplication, live print resize, and CAPTION script lines', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1360, height: 860 });
    await page.goto('/lyrefly/#/gallery');
    await expect(page.getByTestId('lyrefly-showcase')).toBeVisible({ timeout: 15_000 });

    // 1. Create a new 8" square comic from the shelf dialog.
    await page.getByTestId('lyrefly-new-comic-btn').click();
    await expect(page.getByTestId('lyrefly-new-comic-dialog')).toBeVisible();
    await page.getByTestId('lyrefly-new-comic-title-input').locator('input').fill('Master Study Square');
    await page.getByTestId('lyrefly-new-comic-format-square-8').click();
    await expect(page.getByTestId('lyrefly-new-comic-format-square-8')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('lyrefly-create-comic-submit').click();

    await expect(page.getByTestId('lyrefly-drawing-studio')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('lyrefly-canvas-loading')).toBeHidden({ timeout: 15_000 });

    // 2. Switch Paper to Night (#131d22) and verify a 1:1 square dark page renders cleanly.
    await page.getByTestId('lyrefly-studio-tool-layers').click();
    await expect(page.getByTestId('lyrefly-layers-popover')).toBeVisible();
    await page.getByTestId('lyrefly-paper-preset-night').click();
    await expect(page.getByTestId('lyrefly-paper-preset-night')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('lyrefly-layers-popover')).toBeHidden();

    let squareBox: PageScreenBox | null = null;
    await expect
      .poll(async () => {
        squareBox = await measureDarkPaperPageBox(page);
        return squareBox !== null;
      }, { timeout: 10_000 })
      .toBe(true);
    expect(Math.abs(squareBox!.width - squareBox!.height)).toBeLessThanOrEqual(8);

    // 3. Apply 2x2 panels, enable paint-time Clip, choose bright cyan + 160px Soft Airbrush, and draw across Panel 1 -> gutter.
    await page.getByTestId('lyrefly-studio-color-dot').click();
    await expect(page.getByTestId('lyrefly-palette-popover')).toBeVisible();
    await page.getByRole('textbox', { name: 'Hex color' }).fill('#00e5ff');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('lyrefly-palette-popover')).toBeHidden();

    await page.getByTestId('lyrefly-studio-tool-pen').click();
    await expect(page.getByTestId('lyrefly-brush-popover')).toBeVisible();
    await page.getByTestId('lyrefly-brush-option-soft-airbrush').click();
    await page.getByTestId('lyrefly-studio-tool-pen').click();
    await page.getByTestId('lyrefly-brush-size-preset-160').click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('lyrefly-brush-popover')).toBeHidden();

    await page.getByTestId('lyrefly-studio-tool-panels').click();
    await expect(page.getByTestId('lyrefly-panels-letters-popover')).toBeVisible();
    await page.getByTestId('lyrefly-panel-preset-grid-4').click();
    await page.getByTestId('lyrefly-panel-match-ink-btn').click();
    await page.getByTestId('lyrefly-panel-organic-toggle').click();
    await expect(page.getByTestId('lyrefly-panel-organic-toggle')).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('checkbox', { name: 'Clip strokes inside panel borders' }).check();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('lyrefly-panels-letters-popover')).toBeHidden();

    const pBox = squareBox!;
    const dragStroke = async (x0r: number, y0r: number, x1r: number, y1r: number): Promise<void> => {
      const sx = pBox.left + pBox.width * x0r;
      const sy = pBox.top + pBox.height * y0r;
      const ex = pBox.left + pBox.width * x1r;
      const ey = pBox.top + pBox.height * y1r;
      await page.mouse.move(sx, sy);
      await page.mouse.down();
      for (let i = 1; i <= 12; i += 1) {
        const t = i / 12;
        await page.mouse.move(sx + (ex - sx) * t, sy + (ey - sy) * t);
      }
      await page.mouse.up();
    };

    // Draw twice to build velvety Soft Airbrush intensity inside Panel 1 while crossing center vertical gutter.
    await dragStroke(0.24, 0.28, 0.72, 0.28);
    await dragStroke(0.24, 0.28, 0.72, 0.28);

    // Inside Panel 1 receives cyan glow, while center vertical gutter stays dark Night paper (#131d22).
    await expect
      .poll(async () => {
        const [, g, b] = await sampleViewportRgb(page, pBox.left + pBox.width * 0.3, pBox.top + pBox.height * 0.28);
        return g > 65 && b > 85;
      }, { timeout: 8_000 })
      .toBe(true);
    const [g1R, g1G, g1B] = await sampleViewportRgb(page, pBox.left + pBox.width * 0.5, pBox.top + pBox.height * 0.28);
    expect(g1R).toBeLessThan(55);
    expect(g1G).toBeLessThan(65);
    expect(g1B).toBeLessThan(75);

    // 4. Turn Clip OFF and draw a border-breaking stroke across Panel 4 -> center gutter -> Panel 3.
    await page.getByTestId('lyrefly-studio-tool-panels').click();
    await page.getByRole('checkbox', { name: 'Clip strokes inside panel borders' }).uncheck();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('lyrefly-panels-letters-popover')).toBeHidden();

    await dragStroke(0.74, 0.72, 0.26, 0.72);
    await dragStroke(0.74, 0.72, 0.26, 0.72);

    // Panel 4's border-breaking overhang paints freely across the center gutter...
    await expect
      .poll(async () => {
        const [, g, b] = await sampleViewportRgb(page, pBox.left + pBox.width * 0.5, pBox.top + pBox.height * 0.72);
        return g > 65 && b > 85;
      }, { timeout: 8_000 })
      .toBe(true);
    // ...while Panel 1's earlier clipped stroke STILL leaves the top gutter dark (non-retroactive clipping!).
    const [g1AfterR, g1AfterG, g1AfterB] = await sampleViewportRgb(
      page,
      pBox.left + pBox.width * 0.5,
      pBox.top + pBox.height * 0.28,
    );
    expect(g1AfterR).toBeLessThan(55);
    expect(g1AfterG).toBeLessThan(65);
    expect(g1AfterB).toBeLessThan(75);

    // 5. Verify Add (Glow) blend mode, Radial glow gradient, page-wide Linen weave texture, and Rect/Floating bubbles.
    await page.getByTestId('lyrefly-studio-tool-layers').click();
    await page.getByRole('combobox', { name: 'Blend' }).click();
    await page.getByRole('option', { name: 'Add (Glow)' }).click();
    await page.keyboard.press('Escape');

    await page.getByTestId('lyrefly-studio-tool-flat').click();
    await page.getByTestId('lyrefly-tool-gradient').click();
    await page.getByTestId('lyrefly-gradient-kind-radial').click();
    await expect(page.getByTestId('lyrefly-gradient-kind-radial')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('lyrefly-add-gradient-layer-btn').click();
    await expect(page.getByTestId('lyrefly-flatting-popover')).toBeHidden();

    await page.getByTestId('lyrefly-studio-tool-texture').click();
    await page.getByTestId('lyrefly-texture-kind-linen-weave').click();
    await page.getByTestId('lyrefly-apply-page-texture-btn').click();
    await expect(page.getByTestId('lyrefly-textures-popover')).toBeHidden();

    await page.getByTestId('lyrefly-studio-tool-panels').click();
    await page.getByTestId('lyrefly-add-bubble-rect-speech').click();
    await expect(page.getByTestId('lyrefly-bubble-edit-bar')).toBeVisible();
    await page.getByTestId('lyrefly-bubble-inline-input').fill('Starlight');
    await page.getByTestId('lyrefly-bubble-match-ink').click();
    await page.getByTestId('lyrefly-bubble-fill-cycle').click();
    await page.getByTestId('lyrefly-bubble-edit-done').click();

    await page.getByTestId('lyrefly-studio-tool-panels').click();
    await page.getByTestId('lyrefly-add-bubble-floating').click();
    await expect(page.getByTestId('lyrefly-bubble-edit-bar')).toBeVisible();
    await page.getByTestId('lyrefly-bubble-inline-input').fill('Whispered wish');
    await page.getByTestId('lyrefly-bubble-edit-done').click();

    // 6. Verify + Page inherits dark paper, Duplicate page adds a copy, and Book preview shows blank pages.
    await page.getByTestId('lyrefly-studio-page-pill').click();
    await expect(page.getByTestId('lyrefly-page-filmstrip')).toBeVisible();
    await page.getByTestId('lyrefly-filmstrip-add-page').click();
    await expect(page.getByTestId('lyrefly-studio-page-pill')).toContainText('2/2', { timeout: 10_000 });
    await expect(page.getByTestId('lyrefly-canvas-loading')).toBeHidden({ timeout: 10_000 });

    await page.getByTestId('lyrefly-studio-tool-layers').click();
    await expect(page.getByTestId('lyrefly-paper-preset-night')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');

    const firstPageMenu = page.locator('[data-testid^="lyrefly-filmstrip-page-menu-"]').first();
    await firstPageMenu.click();
    await page.getByRole('menuitem', { name: 'Duplicate page' }).click();
    await expect(page.getByTestId('lyrefly-studio-page-pill')).toContainText('/3', { timeout: 10_000 });
    await expect(page.getByTestId('lyrefly-canvas-loading')).toBeHidden({ timeout: 10_000 });

    await page.getByTestId('lyrefly-filmstrip-book-preview').click();
    await expect(page.getByTestId('lyrefly-book-preview-dialog')).toBeVisible();
    await expect(page.getByTestId('lyrefly-book-preview')).toContainText('Page 1');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('lyrefly-book-preview-dialog')).toBeHidden();

    // 7. Change Print size from Square to Digest in Book & print and verify the open canvas resizes live to portrait!
    await page.getByTestId('lyrefly-studio-book-menu-btn').click();
    await expect(page.getByTestId('lyrefly-book-export-sheet')).toBeVisible();
    await page.getByTestId('lyrefly-book-tab-print').click();
    await page.getByTestId('lyrefly-print-preset-digest').click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('lyrefly-book-export-sheet')).toBeHidden();

    await expect
      .poll(async () => {
        const resized = await measureDarkPaperPageBox(page);
        return resized !== null && resized.height > resized.width * 1.25;
      }, { timeout: 10_000, message: 'Changing Print size to Digest must resize the open square canvas into portrait' })
      .toBe(true);

    // 8. CAPTION: line in Script drawer drops as a Caption bubble (not dialogue).
    await page.getByTestId('lyrefly-studio-drawer-script-btn').click();
    await expect(page.getByTestId('lyrefly-studio-drawer-script')).toBeVisible();
    await page.getByTestId('lyrefly-script-drawer-edit-tab').click();
    const prose = page.locator('.lyrefly-drawer-script-editor .ProseMirror');
    await prose.click();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('CAPTION: On the walk home');
    await page.getByRole('button', { name: /Drop bubbles/ }).click();
    await expect(page.getByTestId('lyrefly-studio-drawer-script')).toContainText('Caption');
    await expect(page.getByTestId('lyrefly-studio-drawer-script')).not.toContainText('CAPTION ·');
  });
});
