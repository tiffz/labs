/**
 * Multi-Region Scribble-Guided Quick-Flat solver (LazyBrush / Krita Colorize Mask style).
 *
 * The artist paints quick rough colored dashes inside characters, clothes, hair, and
 * background (optional transparent eraser scribble = label 0), then runs `solveScribbleQuickFlat`.
 * An ink-weighted geodesic watershed priority-flood assigns every region cleanly up to
 * the ink centerlines and across narrow gaps in one pass.
 */
import type { ReferenceAnalysis } from './flattingCache';
import { hexToRgba } from '../comicFlatting';

export interface FlattingScribbleStroke {
  id: string;
  /** Hex color, or `null` to mark transparent / unfilled background. */
  color: string | null;
  radius: number;
  points: Array<{ x: number; y: number }>;
}

export interface ScribbleQuickFlatResult {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  filledPixels: number;
}

const N4X = [-1, 1, 0, 0] as const;
const N4Y = [0, 0, -1, 1] as const;

class MinCostHeap {
  private indices: Int32Array;
  private costs: Float32Array;
  size = 0;

  constructor(initialCapacity = 4096) {
    this.indices = new Int32Array(initialCapacity);
    this.costs = new Float32Array(initialCapacity);
  }

  push(index: number, cost: number): void {
    if (this.size >= this.indices.length) {
      const nextCap = this.indices.length * 2;
      const ni = new Int32Array(nextCap);
      ni.set(this.indices);
      const nc = new Float32Array(nextCap);
      nc.set(this.costs);
      this.indices = ni;
      this.costs = nc;
    }
    let i = this.size++;
    this.indices[i] = index;
    this.costs[i] = cost;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.costs[parent]! <= this.costs[i]!) break;
      const ti = this.indices[parent]!;
      const tc = this.costs[parent]!;
      this.indices[parent] = this.indices[i]!;
      this.costs[parent] = this.costs[i]!;
      this.indices[i] = ti;
      this.costs[i] = tc;
      i = parent;
    }
  }

  pop(): { index: number; cost: number } {
    const index = this.indices[0]!;
    const cost = this.costs[0]!;
    this.size -= 1;
    if (this.size > 0) {
      this.indices[0] = this.indices[this.size]!;
      this.costs[0] = this.costs[this.size]!;
      let i = 0;
      while (true) {
        const left = i * 2 + 1;
        const right = left + 1;
        let smallest = i;
        if (left < this.size && this.costs[left]! < this.costs[smallest]!) smallest = left;
        if (right < this.size && this.costs[right]! < this.costs[smallest]!) smallest = right;
        if (smallest === i) break;
        const ti = this.indices[i]!;
        const tc = this.costs[i]!;
        this.indices[i] = this.indices[smallest]!;
        this.costs[i] = this.costs[smallest]!;
        this.indices[smallest] = ti;
        this.costs[smallest] = tc;
        i = smallest;
      }
    }
    return { index, cost };
  }
}

function rasterizeScribbleSeeds(
  scribbles: FlattingScribbleStroke[],
  width: number,
  height: number,
  inkMask: Uint8Array,
  labels: Int32Array,
  distCost: Float32Array,
  heap: MinCostHeap,
): { palette: Array<string | null> } {
  // Label 0 = unassigned, 1 = transparent background scribble, 2..N = flat colors.
  const palette: Array<string | null> = [null, null];
  const colorToLabel = new Map<string, number>();

  const seedPixel = (x: number, y: number, label: number): void => {
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    const idx = y * width + x;
    if (inkMask[idx]) return;
    if (distCost[idx] === 0 && labels[idx] === label) return;
    labels[idx] = label;
    distCost[idx] = 0;
    heap.push(idx, 0);
  };

  for (const stroke of scribbles) {
    if (stroke.points.length === 0) continue;
    let label = 1;
    if (stroke.color !== null) {
      const key = stroke.color.toLowerCase();
      const existing = colorToLabel.get(key);
      if (existing !== undefined) {
        label = existing;
      } else {
        label = palette.length;
        palette.push(stroke.color);
        colorToLabel.set(key, label);
      }
    }
    const r = Math.max(1, Math.min(12, Math.round(stroke.radius)));
    const r2 = r * r;
    for (let i = 0; i < stroke.points.length; i += 1) {
      const a = stroke.points[i]!;
      const b = i > 0 ? stroke.points[i - 1]! : a;
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const steps = Math.max(1, Math.ceil(dist / Math.max(1, r * 0.5)));
      for (let s = 0; s <= steps; s += 1) {
        const t = s / steps;
        const cx = Math.round(b.x + (a.x - b.x) * t);
        const cy = Math.round(b.y + (a.y - b.y) * t);
        for (let oy = -r; oy <= r; oy += 1) {
          for (let ox = -r; ox <= r; ox += 1) {
            if (ox * ox + oy * oy <= r2) seedPixel(cx + ox, cy + oy, label);
          }
        }
      }
    }
  }

  return { palette };
}

/**
 * Solves multi-region comic flats from colored artist scribbles over cached line art.
 * Stops cleanly at ink centerlines and penalizes narrow gaps so regions don't bleed.
 */
export function solveScribbleQuickFlat(
  analysis: ReferenceAnalysis,
  scribbles: FlattingScribbleStroke[],
  options: { gapClosePx: number; expandPx: number },
): ScribbleQuickFlatResult {
  const { width, height, inkMask, inkStrength, virtualWalls, edt } = analysis;
  const total = width * height;
  const rgba = new Uint8ClampedArray(total * 4);
  const emptyBounds = { minX: width, minY: height, maxX: -1, maxY: -1 };
  if (scribbles.length === 0 || total === 0) {
    return { width, height, rgba, bounds: emptyBounds, filledPixels: 0 };
  }

  const labels = new Int32Array(total);
  const distCost = new Float32Array(total);
  distCost.fill(Infinity);
  const heap = new MinCostHeap(Math.min(65536, Math.max(4096, Math.floor(total * 0.05))));

  const { palette } = rasterizeScribbleSeeds(scribbles, width, height, inkMask, labels, distCost, heap);
  if (heap.size === 0) {
    return { width, height, rgba, bounds: emptyBounds, filledPixels: 0 };
  }

  const gapRadius = Math.max(0, options.gapClosePx) * 0.5;
  const maxAllowedCost = 8500;

  // Geodesic priority-flood: cheap across open paper, high wall across gaps, near-infinite across ink.
  while (heap.size > 0) {
    const { index: pIdx, cost: pCost } = heap.pop();
    if (pCost > distCost[pIdx]!) continue;
    const pLabel = labels[pIdx]!;
    const px = pIdx % width;
    const py = (pIdx - px) / width;

    for (let d = 0; d < 4; d += 1) {
      const qx = px + N4X[d]!;
      const qy = py + N4Y[d]!;
      if (qx < 0 || qx >= width || qy < 0 || qy >= height) continue;
      const qIdx = qy * width + qx;

      // Never cross solid ink centerlines or skeleton virtual gap walls during region labeling.
      if (inkMask[qIdx] || (gapRadius > 0 && virtualWalls[qIdx])) continue;

      let edgeCost = 1 + inkStrength[qIdx]! * 4;
      if (gapRadius > 0 && edt[qIdx]! < gapRadius) {
        const squeeze = gapRadius - edt[qIdx]!;
        edgeCost += squeeze * squeeze * 45;
      }

      const nextCost = pCost + edgeCost;
      if (nextCost < maxAllowedCost && nextCost < distCost[qIdx]!) {
        distCost[qIdx] = nextCost;
        labels[qIdx] = pLabel;
        heap.push(qIdx, nextCost);
      }
    }
  }

  // Centerline-bounded tucking into anti-aliased ink edges for every non-transparent label.
  const expandSteps = Math.max(0, Math.min(4, Math.round(options.expandPx)));
  let expandedLabels = labels;
  if (expandSteps > 0) {
    expandedLabels = new Int32Array(labels);
    let frontier: number[] = [];
    for (let y = 0; y < height; y += 1) {
      const row = y * width;
      for (let x = 0; x < width; x += 1) {
        const idx = row + x;
        if (expandedLabels[idx]! < 2) continue;
        if (
          (x > 0 && expandedLabels[idx - 1] === 0 && inkStrength[idx - 1]! > 0) ||
          (x + 1 < width && expandedLabels[idx + 1] === 0 && inkStrength[idx + 1]! > 0) ||
          (y > 0 && expandedLabels[idx - width] === 0 && inkStrength[idx - width]! > 0) ||
          (y + 1 < height && expandedLabels[idx + width] === 0 && inkStrength[idx + width]! > 0)
        ) {
          frontier.push(idx);
        }
      }
    }

    for (let ring = 0; ring < expandSteps && frontier.length > 0; ring += 1) {
      const next: number[] = [];
      const writes: Array<{ idx: number; label: number }> = [];
      for (let k = 0; k < frontier.length; k += 1) {
        const pIdx = frontier[k]!;
        const pLabel = expandedLabels[pIdx]!;
        const pStr = inkStrength[pIdx]!;
        const px = pIdx % width;
        const py = (pIdx - px) / width;
        for (let d = 0; d < 4; d += 1) {
          const qx = px + N4X[d]!;
          const qy = py + N4Y[d]!;
          if (qx < 0 || qx >= width || qy < 0 || qy >= height) continue;
          const qIdx = qy * width + qx;
          if (expandedLabels[qIdx] !== 0) continue;
          const qStr = inkStrength[qIdx]!;
          if (qStr === 0 || qStr < pStr - 12) continue;
          writes.push({ idx: qIdx, label: pLabel });
          if (qStr < 228) next.push(qIdx);
        }
      }
      for (let i = 0; i < writes.length; i += 1) {
        const w = writes[i]!;
        if (expandedLabels[w.idx] === 0) expandedLabels[w.idx] = w.label;
      }
      frontier = next;
    }
  }

  const paletteRgba = palette.map((hex) => (hex ? hexToRgba(hex, 255) : null));
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let filledPixels = 0;

  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      const idx = row + x;
      const lbl = expandedLabels[idx]!;
      if (lbl < 2) continue;
      const col = paletteRgba[lbl];
      if (!col) continue;
      const o = idx * 4;
      rgba[o] = col.r;
      rgba[o + 1] = col.g;
      rgba[o + 2] = col.b;
      rgba[o + 3] = col.a;
      filledPixels += 1;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }

  return {
    width,
    height,
    rgba,
    bounds: { minX, minY, maxX, maxY },
    filledPixels,
  };
}
