/**
 * Comic-speed flatting algorithms backed by the frontier engine (`flatting/`):
 *  1. Lasso Fill (freehand polygon fill or erase-carve)
 *  2. Reference-Layer Smart Bucket (2D EDT + skeleton ray closure + trapped-ball + centerline expand)
 *  3. Close-and-Fill Sweep (fills enclosed uninked pockets inside a loose loop)
 */
import { analyzeReferenceImage } from './flatting/flattingCache';
import {
  computeFrontierCloseAndFillMask,
  computeTrappedBallFillMask,
} from './flatting/trappedBallFill';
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

export interface FillMaskResult {
  mask: Uint8Array;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  filledPixels: number;
}

/**
 * Reference-layer smart bucket fill using 2D EDT trapped-ball segmentation,
 * Zhang-Suen dangling-endpoint virtual closure, and centerline-bounded expansion.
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
  const analysis = analyzeReferenceImage(
    refData,
    width,
    height,
    options.tolerance,
    options.useReferenceLayers ? options.gapClosePx : 0,
  );
  return computeTrappedBallFillMask(analysis, targetData, seedX, seedY, options);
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
  const analysis = analyzeReferenceImage(refData, width, height, options.tolerance, options.gapClosePx);
  return computeFrontierCloseAndFillMask(analysis, polygon, {
    expandPx: options.expandPx,
    gapClosePx: options.gapClosePx,
  });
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

/** Paints an RGBA pixel buffer directly onto an offscreen canvas. */
export function renderRgbaToCanvas(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const img = ctx.createImageData(width, height);
  img.data.set(rgba);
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
