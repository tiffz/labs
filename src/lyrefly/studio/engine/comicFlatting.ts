/**
 * Comic-speed flatting algorithms:
 *  1. Lasso Fill (freehand polygon fill or erase-carve)
 *  2. Reference-Layer Smart Bucket (morphological gap-closing + anti-alias under-ink expand)
 *  3. Close-and-Fill Sweep (fill every enclosed uninked pocket inside a loose loop)
 */
import type { FlattingOptions } from '../types';

export interface RgbaColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

export function hexToRgba(hex: string, alpha = 255): RgbaColor {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    return {
      r: parseInt(clean[0]! + clean[0]!, 16) || 0,
      g: parseInt(clean[1]! + clean[1]!, 16) || 0,
      b: parseInt(clean[2]! + clean[2]!, 16) || 0,
      a: alpha,
    };
  }
  const num = parseInt(clean.slice(0, 6), 16);
  if (Number.isNaN(num)) return { r: 23, g: 23, b: 23, a: alpha };
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
    a: alpha,
  };
}

/**
 * Dilates a 1-bit binary mask by `radius` pixels using separable max passes (O(W*H)).
 * Used both for gap-closing line barriers and for expanding flats under anti-aliased ink.
 */
export function dilateMask(mask: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  if (radius <= 0) return mask;
  const r = Math.min(8, Math.round(radius));
  const horiz = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    let run = 0;
    for (let x = 0; x < width; x += 1) {
      if (mask[row + x]) run = r + 1;
      if (run > 0) {
        horiz[row + x] = 1;
        run -= 1;
      }
    }
    run = 0;
    for (let x = width - 1; x >= 0; x -= 1) {
      if (mask[row + x]) run = r + 1;
      if (run > 0) {
        horiz[row + x] = 1;
        run -= 1;
      }
    }
  }

  const out = new Uint8Array(width * height);
  for (let x = 0; x < width; x += 1) {
    let run = 0;
    for (let y = 0; y < height; y += 1) {
      if (horiz[y * width + x]) run = r + 1;
      if (run > 0) {
        out[y * width + x] = 1;
        run -= 1;
      }
    }
    run = 0;
    for (let y = height - 1; y >= 0; y -= 1) {
      if (horiz[y * width + x]) run = r + 1;
      if (run > 0) {
        out[y * width + x] = 1;
        run -= 1;
      }
    }
  }
  return out;
}

/** Erodes a 1-bit mask by `radius` pixels (completes morphological closing = dilate -> erode). */
export function erodeMask(mask: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  if (radius <= 0) return mask;
  const inverted = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i += 1) inverted[i] = mask[i] ? 0 : 1;
  const dilatedInv = dilateMask(inverted, width, height, radius);
  const out = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i += 1) out[i] = dilatedInv[i] ? 0 : 1;
  return out;
}

/** Builds a binary ink-barrier mask from RGBA reference data, optionally closing small gaps. */
export function buildInkBarrierMask(
  refData: Uint8ClampedArray,
  width: number,
  height: number,
  alphaThreshold: number,
  gapClosePx: number,
): Uint8Array {
  const mask = new Uint8Array(width * height);
  const thresh = Math.max(8, Math.min(250, alphaThreshold));
  for (let i = 0; i < mask.length; i += 1) {
    if ((refData[i * 4 + 3] ?? 0) >= thresh) mask[i] = 1;
  }
  if (gapClosePx <= 0) return mask;
  // Morphological close bridges tiny gaps in hand-inked outlines without thickening interior lines.
  return erodeMask(dilateMask(mask, width, height, gapClosePx), width, height, gapClosePx);
}

export interface FillMaskResult {
  mask: Uint8Array;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  filledPixels: number;
}

/**
 * Reference-layer smart bucket fill with gap-closing and under-ink dilation.
 * Pure pixel algorithm — fast in-browser and directly unit-testable.
 */
export function computeSmartBucketMask(
  refData: Uint8ClampedArray,
  targetData: Uint8ClampedArray | null,
  width: number,
  height: number,
  seedX: number,
  seedY: number,
  options: Pick<FlattingOptions, 'expandPx' | 'gapClosePx' | 'tolerance' | 'useReferenceLayers'>,
): FillMaskResult {
  const sx = Math.floor(seedX);
  const sy = Math.floor(seedY);
  const empty: FillMaskResult = {
    mask: new Uint8Array(width * height),
    minX: width,
    minY: height,
    maxX: -1,
    maxY: -1,
    filledPixels: 0,
  };
  if (sx < 0 || sx >= width || sy < 0 || sy >= height) return empty;

  const total = width * height;
  const barrier = options.useReferenceLayers
    ? buildInkBarrierMask(refData, width, height, Math.max(24, 255 - options.tolerance * 2), options.gapClosePx)
    : new Uint8Array(total);

  const seedIdx = sy * width + sx;
  if (barrier[seedIdx]) return empty;

  // Also respect existing same-layer color boundaries when refData is not blocking.
  const src = targetData ?? refData;
  const baseR = src[seedIdx * 4] ?? 0;
  const baseG = src[seedIdx * 4 + 1] ?? 0;
  const baseB = src[seedIdx * 4 + 2] ?? 0;
  const baseA = src[seedIdx * 4 + 3] ?? 0;
  const colorTol = Math.max(12, options.tolerance * 2);

  const matchesSeed = (idx: number): boolean => {
    if (barrier[idx]) return false;
    if (options.useReferenceLayers && !targetData) return true;
    const o = idx * 4;
    return (
      Math.abs((src[o] ?? 0) - baseR) <= colorTol &&
      Math.abs((src[o + 1] ?? 0) - baseG) <= colorTol &&
      Math.abs((src[o + 2] ?? 0) - baseB) <= colorTol &&
      Math.abs((src[o + 3] ?? 0) - baseA) <= colorTol
    );
  };

  const filled = new Uint8Array(total);
  const stack = new Int32Array(total);
  let sp = 0;
  stack[sp++] = seedIdx;
  filled[seedIdx] = 1;

  while (sp > 0) {
    const idx = stack[--sp]!;
    const x = idx % width;
    const y = (idx - x) / width;

    if (x > 0 && !filled[idx - 1] && matchesSeed(idx - 1)) {
      filled[idx - 1] = 1;
      stack[sp++] = idx - 1;
    }
    if (x + 1 < width && !filled[idx + 1] && matchesSeed(idx + 1)) {
      filled[idx + 1] = 1;
      stack[sp++] = idx + 1;
    }
    if (y > 0 && !filled[idx - width] && matchesSeed(idx - width)) {
      filled[idx - width] = 1;
      stack[sp++] = idx - width;
    }
    if (y + 1 < height && !filled[idx + width] && matchesSeed(idx + width)) {
      filled[idx + width] = 1;
      stack[sp++] = idx + width;
    }
  }

  // Expand 1-2px so flat color tucks cleanly under anti-aliased inks (zero white fringe).
  const finalMask = options.expandPx > 0 ? dilateMask(filled, width, height, options.expandPx) : filled;
  return summarizeMask(finalMask, width, height);
}

/**
 * Close-and-Fill sweep (Clip Studio Paint killer comic feature):
 * Given a loose freehand loop, fills EVERY enclosed uninked pocket completely inside
 * the loop while ignoring regions that leak outside the loop boundary.
 */
export function computeCloseAndFillMask(
  refData: Uint8ClampedArray,
  width: number,
  height: number,
  polygon: Array<{ x: number; y: number }>,
  options: Pick<FlattingOptions, 'expandPx' | 'gapClosePx' | 'tolerance'>,
): FillMaskResult {
  const empty: FillMaskResult = {
    mask: new Uint8Array(width * height),
    minX: width,
    minY: height,
    maxX: -1,
    maxY: -1,
    filledPixels: 0,
  };
  if (polygon.length < 3) return empty;

  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  for (const pt of polygon) {
    if (pt.x < minX) minX = Math.floor(pt.x);
    if (pt.y < minY) minY = Math.floor(pt.y);
    if (pt.x > maxX) maxX = Math.ceil(pt.x);
    if (pt.y > maxY) maxY = Math.ceil(pt.y);
  }
  const pad = Math.max(4, options.gapClosePx + options.expandPx + 2);
  const bx0 = Math.max(0, minX - pad);
  const by0 = Math.max(0, minY - pad);
  const bx1 = Math.min(width - 1, maxX + pad);
  const by1 = Math.min(height - 1, maxY + pad);
  const bw = bx1 - bx0 + 1;
  const bh = by1 - by0 + 1;
  if (bw <= 2 || bh <= 2) return empty;

  // Rasterize lasso polygon into local ROI mask via scanline even-odd test.
  const insideLasso = new Uint8Array(bw * bh);
  for (let ly = 0; ly < bh; ly += 1) {
    const py = by0 + ly + 0.5;
    const xs: number[] = [];
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const a = polygon[i]!;
      const b = polygon[j]!;
      if ((a.y > py) !== (b.y > py)) {
        xs.push(a.x + ((py - a.y) * (b.x - a.x)) / (b.y - a.y));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const xStart = Math.max(0, Math.floor(xs[k]! - bx0));
      const xEnd = Math.min(bw - 1, Math.ceil(xs[k + 1]! - bx0));
      for (let lx = xStart; lx <= xEnd; lx += 1) {
        insideLasso[ly * bw + lx] = 1;
      }
    }
  }

  // Extract local ink barrier inside ROI.
  const localRef = new Uint8ClampedArray(bw * bh * 4);
  for (let ly = 0; ly < bh; ly += 1) {
    const srcStart = ((by0 + ly) * width + bx0) * 4;
    localRef.set(refData.subarray(srcStart, srcStart + bw * 4), ly * bw * 4);
  }
  const barrier = buildInkBarrierMask(
    localRef,
    bw,
    bh,
    Math.max(24, 255 - options.tolerance * 2),
    options.gapClosePx,
  );

  // Flood-fill everything connected to the exterior of the lasso (through non-ink pixels).
  const exterior = new Uint8Array(bw * bh);
  const stack = new Int32Array(bw * bh);
  let sp = 0;
  for (let i = 0; i < bw * bh; i += 1) {
    if (!insideLasso[i] && !barrier[i]) {
      exterior[i] = 1;
      stack[sp++] = i;
    }
  }
  while (sp > 0) {
    const idx = stack[--sp]!;
    const lx = idx % bw;
    const ly = (idx - lx) / bw;
    if (lx > 0 && !exterior[idx - 1] && !barrier[idx - 1]) {
      exterior[idx - 1] = 1;
      stack[sp++] = idx - 1;
    }
    if (lx + 1 < bw && !exterior[idx + 1] && !barrier[idx + 1]) {
      exterior[idx + 1] = 1;
      stack[sp++] = idx + 1;
    }
    if (ly > 0 && !exterior[idx - bw] && !barrier[idx - bw]) {
      exterior[idx - bw] = 1;
      stack[sp++] = idx - bw;
    }
    if (ly + 1 < bh && !exterior[idx + bw] && !barrier[idx + bw]) {
      exterior[idx + bw] = 1;
      stack[sp++] = idx + bw;
    }
  }

  // Every pixel inside the lasso that is neither ink nor reachable from outside is an enclosed pocket!
  let pockets: Uint8Array = new Uint8Array(bw * bh);
  for (let i = 0; i < bw * bh; i += 1) {
    if (insideLasso[i] && !barrier[i] && !exterior[i]) {
      pockets[i] = 1;
    }
  }
  if (options.expandPx > 0) {
    pockets = dilateMask(pockets, bw, bh, options.expandPx);
  }

  const fullMask = new Uint8Array(width * height);
  for (let ly = 0; ly < bh; ly += 1) {
    for (let lx = 0; lx < bw; lx += 1) {
      if (pockets[ly * bw + lx]) {
        fullMask[(by0 + ly) * width + (bx0 + lx)] = 1;
      }
    }
  }
  return summarizeMask(fullMask, width, height);
}

function summarizeMask(mask: Uint8Array, width: number, height: number): FillMaskResult {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let filledPixels = 0;
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      if (!mask[row + x]) continue;
      filledPixels += 1;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  return { mask, minX, minY, maxX, maxY, filledPixels };
}

/** Paints a 1-bit fill mask onto an RGBA canvas. */
export function renderMaskToCanvas(
  maskResult: FillMaskResult,
  width: number,
  height: number,
  hexColor: string,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx || maskResult.filledPixels === 0) return canvas;

  const rgba = hexToRgba(hexColor, 255);
  const img = ctx.createImageData(width, height);
  const out = img.data;
  const m = maskResult.mask;
  for (let i = 0; i < m.length; i += 1) {
    if (!m[i]) continue;
    const o = i * 4;
    out[o] = rgba.r;
    out[o + 1] = rgba.g;
    out[o + 2] = rgba.b;
    out[o + 3] = rgba.a;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/** Paints a freehand Lasso Fill polygon onto an offscreen canvas and returns its bounds. */
export function renderLassoPolygonToCanvas(
  points: Array<{ x: number; y: number }>,
  width: number,
  height: number,
  hexColor: string,
): { canvas: HTMLCanvasElement; bounds: { minX: number; minY: number; maxX: number; maxY: number } } | null {
  if (points.length < 3) return null;
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  for (const pt of points) {
    if (pt.x < minX) minX = Math.floor(pt.x);
    if (pt.y < minY) minY = Math.floor(pt.y);
    if (pt.x > maxX) maxX = Math.ceil(pt.x);
    if (pt.y > maxY) maxY = Math.ceil(pt.y);
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = hexColor;
  ctx.beginPath();
  ctx.moveTo(points[0]!.x, points[0]!.y);
  for (let i = 1; i < points.length; i += 1) {
    ctx.lineTo(points[i]!.x, points[i]!.y);
  }
  ctx.closePath();
  ctx.fill();
  return {
    canvas,
    bounds: {
      minX: Math.max(0, minX - 2),
      minY: Math.max(0, minY - 2),
      maxX: Math.min(width - 1, maxX + 2),
      maxY: Math.min(height - 1, maxY + 2),
    },
  };
}
