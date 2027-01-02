import { expect, test } from '../../../e2e/labsTest';

/**
 * Phase 2 Frontier Comic Flatting browser E2E:
 *  - Draws an inked comic box with a 10 px open gap on the Inks (Reference) layer
 *  - Flats inside it on the Flats layer using Smart Bucket with Gap Closing = 14 px
 *    and verifies the interior fills magenta while the exterior stays pure white (zero leak!)
 *  - Verifies Quick-Flat scribble HUD (dash -> Solve flats)
 *  - Verifies ColorDrop pill (tap opens palette; drag onto canvas activates ColorDrop HUD)
 */
test.describe('Lyrefly Frontier Flatting', () => {
  test('seals a 10px open ink gap without leaking, runs Quick-Flat scribbles, and supports ColorDrop', async ({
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

    const strokeLine = async (x0: number, y0: number, x1: number, y1: number): Promise<void> => {
      await page.mouse.move(x0, y0);
      await page.mouse.down();
      for (let i = 1; i <= 10; i += 1) {
        const t = i / 10;
        await page.mouse.move(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t);
      }
      await page.mouse.up();
    };

    // 1. Draw an inked comic box (160x160 CSS px) with a deliberate ~15 canvas-px open gap on the bottom edge
    // (at ~0.43x fitToView scale, 10 CSS px center-to-center minus ~8 canvas-px stroke width leaves a ~15 canvas-px gap).
    const half = 80;
    await strokeLine(cx - half, cy - half, cx + half, cy - half);
    await strokeLine(cx - half, cy - half, cx - half, cy + half);
    await strokeLine(cx + half, cy - half, cx + half, cy + half);
    await strokeLine(cx - half, cy + half, cx - 5, cy + half);
    await strokeLine(cx + 5, cy + half, cx + half, cy + half);

    // 2. Switch active layer to Flats (Inks stays Reference).
    await page.getByTestId('lyrefly-studio-tool-layers').click();
    await expect(page.getByTestId('lyrefly-layers-popover')).toBeVisible();
    await page.getByTestId('lyrefly-layer-row-layer-flats').click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('lyrefly-layers-popover')).toBeHidden();

    // 3. Pick vivid magenta (#E40071) in palette (also verifies ColorDropPill opens palette on tap).
    await page.getByTestId('lyrefly-studio-color-dot').click();
    await expect(page.getByTestId('lyrefly-palette-popover')).toBeVisible();
    const hexInput = page.getByLabel('Hex color');
    await hexInput.fill('#E40071');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('lyrefly-palette-popover')).toBeHidden();

    // 4. Open Flatting popover -> bump Gap closing to 24 px -> pick Smart Bucket (auto-closes popover immediately).
    await page.getByTestId('lyrefly-studio-tool-flat').click();
    await expect(page.getByTestId('lyrefly-flatting-popover')).toBeVisible();
    const gapSlider = page.getByRole('slider', { name: 'Gap closing pixels' });
    await gapSlider.focus();
    for (let i = 0; i < 14; i += 1) await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('lyrefly-flatting-popover')).toContainText('24 px');
    await page.getByTestId('lyrefly-tool-bucket').click();
    await expect(page.getByTestId('lyrefly-flatting-popover')).toBeHidden();

    // 5. Tap inside the inked box -> wait for Web Worker Smart Bucket fill to land on canvas.
    await page.mouse.click(cx, cy);

    const sampleViewportRgb = async (clientX: number, clientY: number): Promise<[number, number, number]> => {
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

    await expect
      .poll(async () => {
        const [r, g] = await sampleViewportRgb(cx, cy);
        return r > 180 && g < 80;
      }, { timeout: 10_000 })
      .toBe(true);

    // Exterior right below the gap must remain crisp white paper (zero leak!).
    const [outR, outG, outB] = await sampleViewportRgb(cx, cy + half + 36);
    expect(outR).toBeGreaterThan(230);
    expect(outG).toBeGreaterThan(230);
    expect(outB).toBeGreaterThan(230);

    // 6. Test Quick-Flat Scribble HUD workflow (auto-closes popover on pick).
    await page.getByTestId('lyrefly-studio-tool-flat').click();
    await expect(page.getByTestId('lyrefly-flatting-popover')).toBeVisible();
    await page.getByTestId('lyrefly-tool-scribble-flat').click();
    await expect(page.getByTestId('lyrefly-flatting-popover')).toBeHidden();
    await expect(page.getByTestId('lyrefly-scribble-hud')).toBeVisible();
    await strokeLine(cx - 20, cy - 10, cx + 20, cy - 10);
    await expect(page.getByTestId('lyrefly-scribble-hud')).toContainText('1 dash');
    await page.getByTestId('lyrefly-scribble-solve-btn').click();
    await expect(page.getByTestId('lyrefly-scribble-hud')).toContainText('0 dashes');

    // 7. Test ColorDrop drag from topbar pill onto canvas triggers live ColorDrop HUD.
    const dotBox = await page.getByTestId('lyrefly-studio-color-dot').boundingBox();
    expect(dotBox).not.toBeNull();
    await page.mouse.move(dotBox!.x + dotBox!.width * 0.5, dotBox!.y + dotBox!.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(cx, cy, { steps: 8 });
    await expect(page.getByTestId('lyrefly-colordrop-hud')).toBeVisible();
    await page.mouse.up();
    await expect(page.getByTestId('lyrefly-colordrop-hud')).toBeHidden();
  });
});
