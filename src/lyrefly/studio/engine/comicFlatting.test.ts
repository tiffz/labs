import { describe, expect, it } from 'vitest';

import { computeCloseAndFillMask, computeSmartBucketMask } from './comicFlatting';

function makeBlankRgba(w: number, h: number): Uint8ClampedArray {
  return new Uint8ClampedArray(w * h * 4);
}

function drawInkRect(
  data: Uint8ClampedArray,
  w: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  gapX?: { from: number; to: number },
): void {
  const put = (x: number, y: number): void => {
    const o = (y * w + x) * 4;
    data[o] = 20;
    data[o + 1] = 20;
    data[o + 2] = 20;
    data[o + 3] = 255;
  };
  for (let x = x0; x <= x1; x += 1) {
    put(x, y0);
    if (!gapX || x < gapX.from || x > gapX.to) put(x, y1);
  }
  for (let y = y0; y <= y1; y += 1) {
    put(x0, y);
    put(x1, y);
  }
}

describe('comicFlatting', () => {
  it('closes a small 2px ink gap so Smart Bucket stays inside the inked shape', () => {
    const w = 60;
    const h = 60;
    const inks = makeBlankRgba(w, h);
    // Box from (15,15) to (45,45) with a 2px gap in the bottom edge at x=29..30.
    drawInkRect(inks, w, 15, 15, 45, 45, { from: 29, to: 30 });

    const leaky = computeSmartBucketMask(inks, null, w, h, 30, 30, {
      expandPx: 0,
      gapClosePx: 0,
      tolerance: 24,
      useReferenceLayers: true,
    });
    expect(leaky.mask[5 * w + 5]).toBe(1);

    const closed = computeSmartBucketMask(inks, null, w, h, 30, 30, {
      expandPx: 0,
      gapClosePx: 2,
      tolerance: 24,
      useReferenceLayers: true,
    });
    expect(closed.mask[30 * w + 30]).toBe(1);
    expect(closed.mask[5 * w + 5]).toBe(0);
  });

  it('expands flats by expandPx so flat color tucks cleanly under anti-aliased ink', () => {
    const w = 40;
    const h = 40;
    const inks = makeBlankRgba(w, h);
    drawInkRect(inks, w, 10, 10, 30, 30);

    const tight = computeSmartBucketMask(inks, null, w, h, 20, 20, {
      expandPx: 0,
      gapClosePx: 0,
      tolerance: 24,
      useReferenceLayers: true,
    });
    const expanded = computeSmartBucketMask(inks, null, w, h, 20, 20, {
      expandPx: 1,
      gapClosePx: 0,
      tolerance: 24,
      useReferenceLayers: true,
    });

    // Pixel on the ink border (10,20) is unfilled when expandPx=0, tucked under ink when expandPx=1.
    expect(tight.mask[20 * w + 10]).toBe(0);
    expect(expanded.mask[20 * w + 10]).toBe(1);
    expect(expanded.filledPixels).toBeGreaterThan(tight.filledPixels);
  });

  it('Close-and-Fill fills enclosed pockets inside the lasso without leaking into outside background', () => {
    const w = 64;
    const h = 64;
    const inks = makeBlankRgba(w, h);
    drawInkRect(inks, w, 14, 14, 28, 28);
    drawInkRect(inks, w, 34, 14, 48, 28);

    const lasso = [
      { x: 10, y: 10 },
      { x: 54, y: 10 },
      { x: 54, y: 34 },
      { x: 10, y: 34 },
    ];
    const result = computeCloseAndFillMask(inks, w, h, lasso, {
      expandPx: 0,
      gapClosePx: 1,
      tolerance: 24,
    });

    // Both enclosed boxes are filled; gap between boxes connected to exterior is untouched.
    expect(result.mask[20 * w + 20]).toBe(1);
    expect(result.mask[20 * w + 40]).toBe(1);
    expect(result.mask[20 * w + 31]).toBe(0);
    expect(result.mask[2 * w + 2]).toBe(0);
  });
});
