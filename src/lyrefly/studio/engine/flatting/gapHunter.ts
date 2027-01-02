/**
 * Deterministic Gap Hunter (inspired by "No Pixel Left Behind", 2026) and
 * Unfilled-Area Sweep Brush for catching missed crevices and micro-specks in comic flats.
 */
import { expandMaskToInkCenterline } from './centerlineExpand';
import type { ReferenceAnalysis } from './flattingCache';
import { summarizeFillMask } from './trappedBallFill';
import { hexToRgba, type FillMaskResult } from '../comicFlatting';

export interface MissedFlatPocket {
  id: string;
  cx: number;
  cy: number;
  /** Guaranteed interior pixel belonging to this pocket component (safe even for concave pockets). */
  seedX: number;
  seedY: number;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  pixelCount: number;
  /** Dominant neighboring flat hex color if surrounded by painted flats; null if purely ink-surrounded. */
  suggestedColor: string | null;
}

export interface GapHuntReport {
  pockets: MissedFlatPocket[];
  totalMissedPixels: number;
}

const N4X = [-1, 1, 0, 0] as const;
const N4Y = [0, 0, -1, 1] as const;

function rgbToHex(r: number, g: number, b: number): string {
  const h = (n: number) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

/**
 * Scans the active Flats layer against the Reference ink layer to locate tiny
 * unpainted pockets (crevices, corners, trapped specs) enclosed by ink and/or flats.
 */
export function findMissedFlatPockets(
  analysis: ReferenceAnalysis,
  flatData: Uint8ClampedArray,
  options?: { maxPocketAreaPx?: number; maxPockets?: number },
): GapHuntReport {
  const { width, height, inkMask, virtualWalls } = analysis;
  const total = width * height;
  const maxArea = options?.maxPocketAreaPx ?? Math.max(900, Math.min(180_000, Math.round(total * 0.025)));
  const maxPureInkArea = options?.maxPocketAreaPx
    ? Math.min(options.maxPocketAreaPx, 240)
    : Math.max(240, Math.min(60_000, Math.round(total * 0.008)));
  const maxPockets = options?.maxPockets ?? 80;
  const visited = new Uint8Array(total);
  const stack = new Int32Array(total);
  const pockets: MissedFlatPocket[] = [];
  let totalMissedPixels = 0;

  const isEmptyUninked = (idx: number): boolean =>
    !inkMask[idx] && !virtualWalls[idx] && (flatData[idx * 4 + 3] ?? 0) < 24;

  for (let y = 1; y < height - 1; y += 1) {
    const row = y * width;
    for (let x = 1; x < width - 1; x += 1) {
      const start = row + x;
      if (visited[start] || !isEmptyUninked(start)) continue;

      let sp = 0;
      stack[sp++] = start;
      visited[start] = 1;

      let count = 0;
      let sumX = 0;
      let sumY = 0;
      let minX = x;
      let minY = y;
      let maxX = x;
      let maxY = y;
      let touchesEdge = false;
      const neighborColors = new Map<string, number>();

      while (sp > 0) {
        const cur = stack[--sp]!;
        const px = cur % width;
        const py = (cur - px) / width;
        count += 1;
        sumX += px;
        sumY += py;
        if (px < minX) minX = px;
        if (py < minY) minY = py;
        if (px > maxX) maxX = px;
        if (py > maxY) maxY = py;
        if (px === 0 || px === width - 1 || py === 0 || py === height - 1) {
          touchesEdge = true;
        }

        for (let d = 0; d < 4; d += 1) {
          const nx = px + N4X[d]!;
          const ny = py + N4Y[d]!;
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
          const nIdx = ny * width + nx;
          if (isEmptyUninked(nIdx)) {
            if (!visited[nIdx]) {
              visited[nIdx] = 1;
              stack[sp++] = nIdx;
            }
          } else if ((flatData[nIdx * 4 + 3] ?? 0) >= 200) {
            const o = nIdx * 4;
            const hex = rgbToHex(flatData[o] ?? 0, flatData[o + 1] ?? 0, flatData[o + 2] ?? 0);
            neighborColors.set(hex, (neighborColors.get(hex) ?? 0) + 1);
          }
        }
      }

      if (touchesEdge || count > maxArea || count < 1) continue;

      let suggestedColor: string | null = null;
      let bestVotes = 0;
      for (const [hex, votes] of neighborColors.entries()) {
        if (votes > bestVotes) {
          bestVotes = votes;
          suggestedColor = hex;
        }
      }

      // Require touching at least one existing flat OR being a bounded enclosed pocket.
      if (!suggestedColor && count > maxPureInkArea) continue;

      totalMissedPixels += count;
      pockets.push({
        id: `pocket-${minX}-${minY}-${count}`,
        cx: Math.round(sumX / count),
        cy: Math.round(sumY / count),
        seedX: x,
        seedY: y,
        bounds: { minX, minY, maxX, maxY },
        pixelCount: count,
        suggestedColor,
      });
    }
  }

  pockets.sort((a, b) => b.pixelCount - a.pixelCount);
  return {
    pockets: pockets.slice(0, maxPockets),
    totalMissedPixels,
  };
}

/**
 * 1-click auto-fill for all missed pockets that border existing flats (or uses
 * `fallbackColor` when specified), returning an RGBA patch ready to composite atomically.
 */
export function buildAutoFillMissedPocketsRgba(
  analysis: ReferenceAnalysis,
  flatData: Uint8ClampedArray,
  options: { maxPocketAreaPx?: number; expandPx: number; fallbackColor?: string },
): {
  rgba: Uint8ClampedArray;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  filledPockets: number;
  filledPixels: number;
} {
  const { width, height, inkMask, inkStrength, virtualWalls } = analysis;
  const total = width * height;
  const rgba = new Uint8ClampedArray(total * 4);
  const report = findMissedFlatPockets(analysis, flatData, { maxPocketAreaPx: options.maxPocketAreaPx });
  if (report.pockets.length === 0) {
    return {
      rgba,
      bounds: { minX: width, minY: height, maxX: -1, maxY: -1 },
      filledPockets: 0,
      filledPixels: 0,
    };
  }

  const isEmptyUninked = (idx: number): boolean =>
    !inkMask[idx] && !virtualWalls[idx] && (flatData[idx * 4 + 3] ?? 0) < 24;

  const stack = new Int32Array(total);
  const filledAny = new Uint8Array(total);
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let filledPockets = 0;
  let filledPixels = 0;

  for (const pocket of report.pockets) {
    const color = pocket.suggestedColor ?? options.fallbackColor ?? null;
    if (!color) continue;
    const col = hexToRgba(color, 255);
    const localMask = new Uint8Array(total);

    // Seed from the guaranteed interior pixel captured during component discovery so
    // concave (e.g. L-shaped) pockets can never accidentally seed the exterior.
    const seed = pocket.seedY * width + pocket.seedX;
    if (seed < 0 || seed >= total || filledAny[seed] || !isEmptyUninked(seed)) continue;

    let sp = 0;
    stack[sp++] = seed;
    localMask[seed] = 1;
    while (sp > 0) {
      const cur = stack[--sp]!;
      const px = cur % width;
      const py = (cur - px) / width;
      for (let d = 0; d < 4; d += 1) {
        const nx = px + N4X[d]!;
        const ny = py + N4Y[d]!;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const nIdx = ny * width + nx;
        if (!localMask[nIdx] && !filledAny[nIdx] && isEmptyUninked(nIdx)) {
          localMask[nIdx] = 1;
          stack[sp++] = nIdx;
        }
      }
    }

    const expanded =
      options.expandPx > 0
        ? expandMaskToInkCenterline(localMask, inkStrength, width, height, options.expandPx)
        : localMask;

    let wrote = 0;
    for (let i = 0; i < total; i += 1) {
      if (!expanded[i] || filledAny[i]) continue;
      // Never overwrite an already-opaque flat pixel with another pocket's neighbor color.
      if ((flatData[i * 4 + 3] ?? 0) >= 220 && !inkMask[i]) continue;
      filledAny[i] = 1;
      const o = i * 4;
      rgba[o] = col.r;
      rgba[o + 1] = col.g;
      rgba[o + 2] = col.b;
      rgba[o + 3] = col.a;
      const px = i % width;
      const py = (i - px) / width;
      if (px < minX) minX = px;
      if (py < minY) minY = py;
      if (px > maxX) maxX = px;
      if (py > maxY) maxY = py;
      wrote += 1;
    }
    if (wrote > 0) {
      filledPockets += 1;
      filledPixels += wrote;
    }
  }

  return { rgba, bounds: { minX, minY, maxX, maxY }, filledPockets, filledPixels };
}

/**
 * Unfilled-Area Sweep Brush: paints ONLY unpainted non-ink crevices and small enclosed
 * pockets touched by a freehand brush sweep — never overwriting existing flats or ink.
 */
export function computeUnfilledSweepMask(
  analysis: ReferenceAnalysis,
  flatData: Uint8ClampedArray,
  points: Array<{ x: number; y: number }>,
  brushRadius: number,
  options: { expandPx: number; maxPocketAreaPx?: number },
): FillMaskResult {
  const { width, height, inkMask, inkStrength, virtualWalls } = analysis;
  const total = width * height;
  const mask = new Uint8Array(total);
  if (points.length === 0 || total === 0) return summarizeFillMask(mask, width, height);

  const r = Math.max(2, Math.min(48, Math.round(brushRadius)));
  const r2 = r * r;
  const maxPocket = options.maxPocketAreaPx ?? 600;
  const isEmptyUninked = (idx: number): boolean =>
    !inkMask[idx] && !virtualWalls[idx] && (flatData[idx * 4 + 3] ?? 0) < 24;

  // Rasterize touched unpainted pixels under the sweep path.
  const touchedSeeds: number[] = [];
  const inBrush = new Uint8Array(total);
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i]!;
    const b = i > 0 ? points[i - 1]! : a;
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    const steps = Math.max(1, Math.ceil(dist / Math.max(1, r * 0.4)));
    for (let s = 0; s <= steps; s += 1) {
      const t = s / steps;
      const cx = Math.round(b.x + (a.x - b.x) * t);
      const cy = Math.round(b.y + (a.y - b.y) * t);
      for (let oy = -r; oy <= r; oy += 1) {
        const py = cy + oy;
        if (py < 0 || py >= height) continue;
        for (let ox = -r; ox <= r; ox += 1) {
          if (ox * ox + oy * oy > r2) continue;
          const px = cx + ox;
          if (px < 0 || px >= width) continue;
          const idx = py * width + px;
          if (!inBrush[idx] && isEmptyUninked(idx)) {
            inBrush[idx] = 1;
            touchedSeeds.push(idx);
          }
        }
      }
    }
  }

  // For each connected unpainted component touched by the brush:
  // if it's a small enclosed crevice (<= maxPocket & not touching canvas border), fill the entire crevice!
  // Otherwise fill only the pixels directly swept by the brush so we never accidentally flood the page sky.
  const visited = new Uint8Array(total);
  const stack = new Int32Array(total);
  const comp: number[] = [];

  for (let k = 0; k < touchedSeeds.length; k += 1) {
    const seed = touchedSeeds[k]!;
    if (visited[seed]) continue;
    comp.length = 0;
    let sp = 0;
    let escaped = false;
    stack[sp++] = seed;
    visited[seed] = 1;

    while (sp > 0) {
      const cur = stack[--sp]!;
      comp.push(cur);
      const px = cur % width;
      const py = (cur - px) / width;
      if (px === 0 || px === width - 1 || py === 0 || py === height - 1 || comp.length > maxPocket) {
        escaped = true;
      }
      if (!escaped) {
        for (let d = 0; d < 4; d += 1) {
          const nx = px + N4X[d]!;
          const ny = py + N4Y[d]!;
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
          const nIdx = ny * width + nx;
          if (!visited[nIdx] && isEmptyUninked(nIdx)) {
            visited[nIdx] = 1;
            stack[sp++] = nIdx;
          }
        }
      }
    }

    if (!escaped) {
      for (let i = 0; i < comp.length; i += 1) mask[comp[i]!] = 1;
    } else {
      for (let i = 0; i < comp.length; i += 1) {
        const idx = comp[i]!;
        if (inBrush[idx]) mask[idx] = 1;
      }
    }
  }

  // Also keep any remaining brush-touched pixels whose component aborted early.
  for (let k = 0; k < touchedSeeds.length; k += 1) {
    mask[touchedSeeds[k]!] = 1;
  }

  const finalMask =
    options.expandPx > 0
      ? expandMaskToInkCenterline(mask, inkStrength, width, height, options.expandPx)
      : mask;
  return summarizeFillMask(finalMask, width, height);
}
