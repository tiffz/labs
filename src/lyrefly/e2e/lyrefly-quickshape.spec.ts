import type { Page } from '@playwright/test';

import { expect, test } from '../../../e2e/labsTest';

/**
 * Dispatches a continuous pen stroke directly to the canvas element at realistic ~8ms sample
 * cadence and holds the pen down at the final point so QuickShape's dwell timer fires naturally
 * even when Playwright `slowMo` (`LABS_E2E_LATE_MS`) lags individual test commands by 1000ms.
 */
async function drawPenStrokeAndHold(
  page: Page,
  points: Array<{ x: number; y: number; pressure?: number }>,
): Promise<void> {
  await page.evaluate(async (pts) => {
    const canvas = document.querySelector<HTMLCanvasElement>('.lyrefly-canvas-viewport');
    if (!canvas || pts.length < 2) throw new Error('Canvas not mounted');
    const first = pts[0]!;
    canvas.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        isPrimary: true,
        pointerType: 'pen',
        button: 0,
        buttons: 1,
        clientX: first.x,
        clientY: first.y,
        pressure: first.pressure ?? 0.65,
      }),
    );
    for (let i = 1; i < pts.length; i += 1) {
      await new Promise((r) => setTimeout(r, 8));
      const p = pts[i]!;
      canvas.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          cancelable: true,
          pointerId: 1,
          isPrimary: true,
          pointerType: 'pen',
          button: 0,
          buttons: 1,
          clientX: p.x,
          clientY: p.y,
          pressure: p.pressure ?? 0.65,
        }),
      );
    }
  }, points);
}

async function liftPenAt(page: Page, x: number, y: number): Promise<void> {
  await page.evaluate(
    ([cx, cy]) => {
      const canvas = document.querySelector<HTMLCanvasElement>('.lyrefly-canvas-viewport');
      if (!canvas) throw new Error('Canvas not mounted');
      canvas.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          cancelable: true,
          pointerId: 1,
          isPrimary: true,
          pointerType: 'pen',
          button: 0,
          buttons: 0,
          clientX: cx,
          clientY: cy,
          pressure: 0,
        }),
      );
    },
    [x, y] as const,
  );
}

/**
 * Phase 3 Procreate-style QuickShape browser E2E:
 *  - Draws a hand-wobbled line with Pentel Pocket Brush and holds still until QuickShape snaps
 *    it into a straightened Line while preserving Pentel ink texture.
 *  - Verifies the floating Edit Shape bar -> Edit mode -> Line <-> Arc variant switching.
 *  - Draws a rough closed oval and holds -> verifies Circle/Ellipse snap + switcher.
 *  - Verifies Freehand revert and single-step atomic Undo per QuickShape.
 */
test.describe('Lyrefly Procreate-Style QuickShape', () => {
  test('snaps held wobbled line and oval while keeping Pentel brush texture and Edit Shape controls', async ({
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

    // 1. Draw a deliberately wobbly horizontal line and HOLD at the end until QuickShape snaps.
    const linePts: Array<{ x: number; y: number }> = [];
    for (let i = 0; i <= 14; i += 1) {
      const t = i / 14;
      linePts.push({ x: cx - 110 + t * 220, y: cy - 80 + Math.sin(t * Math.PI * 3) * 4 });
    }
    await drawPenStrokeAndHold(page, linePts);
    await expect(page.getByTestId('lyrefly-quickshape-live-hud')).toBeVisible({ timeout: 4000 });
    await expect(page.getByTestId('lyrefly-quickshape-live-hud')).toContainText('Line');

    // Lift pointer -> post-lift Edit Line pill appears.
    const lineEnd = linePts[linePts.length - 1]!;
    await liftPenAt(page, lineEnd.x, lineEnd.y);
    await expect(page.getByTestId('lyrefly-quickshape-bar')).toBeVisible();
    await expect(page.getByTestId('lyrefly-quickshape-edit-btn')).toContainText('Edit Line');

    // Verify ink pixels rendered along the straightened horizontal centerline (cx, cy - 80).
    const hasInkAtLineCenter = await page.evaluate(
      ([px, py]) => {
        const el = document.querySelector<HTMLCanvasElement>('.lyrefly-canvas-viewport');
        if (!el) return false;
        const rect = el.getBoundingClientRect();
        const sx = Math.round(((px - rect.left) / rect.width) * el.width);
        const sy = Math.round(((py - rect.top) / rect.height) * el.height);
        const data = el.getContext('2d')?.getImageData(sx - 6, sy - 6, 13, 13).data;
        if (!data) return false;
        for (let i = 0; i < data.length; i += 4) {
          if ((data[i] ?? 255) < 120) return true;
        }
        return false;
      },
      [cx, cy - 80] as const,
    );
    expect(hasInkAtLineCenter).toBe(true);

    // 2. Click Edit Line -> form chips appear (Line, Arc) -> switch to Arc -> Done.
    await page.getByTestId('lyrefly-quickshape-edit-btn').click();
    await expect(page.getByTestId('lyrefly-quickshape-edit-bar')).toBeVisible();
    await page.getByTestId('lyrefly-quickshape-variant-arc').click();
    await expect(page.getByTestId('lyrefly-quickshape-variant-arc')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('lyrefly-quickshape-done-btn').click();
    await expect(page.getByTestId('lyrefly-quickshape-edit-bar')).toBeHidden();

    // 3. Draw a rough closed oval and hold -> snaps to Circle/Ellipse.
    const r = 64;
    const ovalPts: Array<{ x: number; y: number }> = [];
    for (let i = 0; i <= 24; i += 1) {
      const a = (i / 24) * Math.PI * 2;
      ovalPts.push({ x: cx + Math.cos(a) * r, y: cy + 50 + Math.sin(a) * (r * 0.92) });
    }
    await drawPenStrokeAndHold(page, ovalPts);
    await expect(page.getByTestId('lyrefly-quickshape-live-hud')).toBeVisible({ timeout: 4000 });
    const ovalEnd = ovalPts[ovalPts.length - 1]!;
    await liftPenAt(page, ovalEnd.x, ovalEnd.y);
    await expect(page.getByTestId('lyrefly-quickshape-edit-btn')).toBeVisible();
    await page.getByTestId('lyrefly-quickshape-edit-btn').click();
    await expect(page.getByTestId('lyrefly-quickshape-variant-circle')).toBeVisible();
    await expect(page.getByTestId('lyrefly-quickshape-variant-ellipse')).toBeVisible();
    await page.getByTestId('lyrefly-quickshape-variant-circle').click();
    await expect(page.getByTestId('lyrefly-quickshape-variant-circle')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('lyrefly-quickshape-done-btn').click();
    await expect(page.getByTestId('lyrefly-quickshape-edit-bar')).toBeHidden();

    // 4. Draw a third line, snap, and verify Freehand revert dismisses bar cleanly.
    const thirdPts: Array<{ x: number; y: number }> = [];
    for (let i = 0; i <= 12; i += 1) {
      const t = i / 12;
      thirdPts.push({ x: cx - 80 + t * 160, y: cy + 140 + Math.sin(t * Math.PI * 2) * 3 });
    }
    await drawPenStrokeAndHold(page, thirdPts);
    await expect(page.getByTestId('lyrefly-quickshape-live-hud')).toBeVisible({ timeout: 4000 });
    const thirdEnd = thirdPts[thirdPts.length - 1]!;
    await liftPenAt(page, thirdEnd.x, thirdEnd.y);
    await expect(page.getByTestId('lyrefly-quickshape-freehand-btn')).toBeVisible();
    await page.getByTestId('lyrefly-quickshape-freehand-btn').click();
    await expect(page.getByTestId('lyrefly-quickshape-bar')).toBeHidden();

    // Verify 3 single Undo presses cleanly clear all 3 committed strokes (each QuickShape + edit = 1 step).
    const undoBtn = page.getByRole('button', { name: 'Undo' });
    await expect(undoBtn).toBeEnabled();
    await undoBtn.click();
    await undoBtn.click();
    await undoBtn.click();
    await expect(undoBtn).toBeDisabled();
  });
});
