/**
 * Zhang-Suen medial-axis skeletonization + tangent-ray dangling-endpoint closure
 * (inspired by G'MIC Smart Coloring and Asrin et al., 2025).
 *
 * Bridges intentional/accidental line gaps up to `gapClosePx` by drawing temporary
 * 1-px virtual closure walls between facing dangling endpoints or endpoint-to-ink
 * T-junctions — without ever altering the artist's actual ink layer.
 */

const DX8 = [0, 1, 1, 1, 0, -1, -1, -1] as const;
const DY8 = [-1, -1, 0, 1, 1, 1, 0, -1] as const;

/**
 * Active-pixel Zhang-Suen thinning: only visits foreground ink pixels (typically
 * 3-8% of a comic page), keeping full-resolution thinning fast (< 15 ms).
 */
export function computeInkSkeleton(
  inkMask: Uint8Array,
  width: number,
  height: number,
  maxIterations = 18,
): Uint8Array {
  const skel = new Uint8Array(inkMask);
  if (width < 3 || height < 3) return skel;

  let active: number[] = [];
  for (let y = 1; y < height - 1; y += 1) {
    const row = y * width;
    for (let x = 1; x < width - 1; x += 1) {
      if (skel[row + x]) active.push(row + x);
    }
  }
  if (active.length === 0) return skel;

  const toRemove: number[] = [];

  for (let iter = 0; iter < maxIterations; iter += 1) {
    let changed = false;

    for (let step = 0; step < 2; step += 1) {
      toRemove.length = 0;
      const nextActive: number[] = [];

      for (let k = 0; k < active.length; k += 1) {
        const idx = active[k]!;
        if (!skel[idx]) continue;

        const p2 = skel[idx - width]!;
        const p3 = skel[idx - width + 1]!;
        const p4 = skel[idx + 1]!;
        const p5 = skel[idx + width + 1]!;
        const p6 = skel[idx + width]!;
        const p7 = skel[idx + width - 1]!;
        const p8 = skel[idx - 1]!;
        const p9 = skel[idx - width - 1]!;

        const neighbors = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
        if (neighbors < 2 || neighbors > 6) {
          nextActive.push(idx);
          continue;
        }

        const transitions =
          (p2 === 0 && p3 === 1 ? 1 : 0) +
          (p3 === 0 && p4 === 1 ? 1 : 0) +
          (p4 === 0 && p5 === 1 ? 1 : 0) +
          (p5 === 0 && p6 === 1 ? 1 : 0) +
          (p6 === 0 && p7 === 1 ? 1 : 0) +
          (p7 === 0 && p8 === 1 ? 1 : 0) +
          (p8 === 0 && p9 === 1 ? 1 : 0) +
          (p9 === 0 && p2 === 1 ? 1 : 0);

        if (transitions !== 1) {
          nextActive.push(idx);
          continue;
        }

        const cond =
          step === 0
            ? p2 * p4 * p6 === 0 && p4 * p6 * p8 === 0
            : p2 * p4 * p8 === 0 && p2 * p6 * p8 === 0;

        if (cond) {
          toRemove.push(idx);
        } else {
          nextActive.push(idx);
        }
      }

      if (toRemove.length > 0) {
        changed = true;
        for (let i = 0; i < toRemove.length; i += 1) {
          skel[toRemove[i]!] = 0;
        }
      }
      active = nextActive;
    }

    if (!changed) break;
  }

  return skel;
}

export interface DanglingEndpoint {
  x: number;
  y: number;
  /** Outward unit tangent pointing INTO the open gap. */
  tx: number;
  ty: number;
}

/** Finds 1-neighbor dangling tips on the medial skeleton and estimates outward tangents. */
export function detectDanglingEndpoints(
  skel: Uint8Array,
  width: number,
  height: number,
): DanglingEndpoint[] {
  const endpoints: DanglingEndpoint[] = [];
  if (width < 3 || height < 3) return endpoints;

  for (let y = 1; y < height - 1; y += 1) {
    const row = y * width;
    for (let x = 1; x < width - 1; x += 1) {
      const idx = row + x;
      if (!skel[idx]) continue;

      let count = 0;
      let nextX = x;
      let nextY = y;
      for (let d = 0; d < 8; d += 1) {
        const nx = x + DX8[d]!;
        const ny = y + DY8[d]!;
        if (skel[ny * width + nx]) {
          count += 1;
          nextX = nx;
          nextY = ny;
        }
      }
      if (count !== 1) continue;

      // Walk 5 steps back along the skeleton chain for a stable outward tangent.
      let prevX = x;
      let prevY = y;
      let curX = nextX;
      let curY = nextY;
      for (let step = 0; step < 5; step += 1) {
        let foundNext = false;
        let candX = curX;
        let candY = curY;
        let branchCount = 0;
        for (let d = 0; d < 8; d += 1) {
          const nx = curX + DX8[d]!;
          const ny = curY + DY8[d]!;
          if (nx <= 0 || nx >= width - 1 || ny <= 0 || ny >= height - 1) continue;
          if ((nx === prevX && ny === prevY) || !skel[ny * width + nx]) continue;
          branchCount += 1;
          candX = nx;
          candY = ny;
        }
        if (branchCount === 1) {
          prevX = curX;
          prevY = curY;
          curX = candX;
          curY = candY;
          foundNext = true;
        }
        if (!foundNext) break;
      }

      const vx = x - curX;
      const vy = y - curY;
      const len = Math.hypot(vx, vy);
      if (len < 0.5) continue;
      endpoints.push({ x, y, tx: vx / len, ty: vy / len });
    }
  }

  return endpoints;
}

function drawVirtualSegment(
  walls: Uint8Array,
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): void {
  let cx = Math.round(x0);
  let cy = Math.round(y0);
  const tx = Math.round(x1);
  const ty = Math.round(y1);
  const dx = Math.abs(tx - cx);
  const dy = Math.abs(ty - cy);
  const sx = cx < tx ? 1 : -1;
  const sy = cy < ty ? 1 : -1;
  let err = dx - dy;

  for (let guard = 0; guard < 128; guard += 1) {
    if (cx >= 0 && cx < width && cy >= 0 && cy < height) {
      walls[cy * width + cx] = 1;
    }
    if (cx === tx && cy === ty) break;
    const e2 = err * 2;
    if (e2 > -dy) {
      err -= dy;
      cx += sx;
    }
    if (e2 < dx) {
      err += dx;
      cy += sy;
    }
  }
}

/**
 * Builds a binary mask of temporary virtual closure walls bridging open ink gaps
 * up to `gapClosePx` using:
 *   1. Mutual facing dangling-endpoint pairs (within `±42°` cone), and
 *   2. Endpoint-to-ink T-junction tangent rays (within `±16°` cone).
 */
export function buildSkeletonClosureWalls(
  inkMask: Uint8Array,
  width: number,
  height: number,
  gapClosePx: number,
): Uint8Array {
  const walls = new Uint8Array(width * height);
  if (gapClosePx < 1) return walls;

  const skel = computeInkSkeleton(inkMask, width, height);
  const endpoints = detectDanglingEndpoints(skel, width, height);
  if (endpoints.length === 0) return walls;

  const maxPairDist = gapClosePx * 1.45 + 2;
  const maxRayDist = gapClosePx * 1.3 + 1.5;
  const cosPairCone = Math.cos((42 * Math.PI) / 180);
  const paired = new Uint8Array(endpoints.length);

  // Spatial bucket index for O(E) neighbor lookup even on busy crosshatched pages.
  const cellSize = Math.max(8, Math.ceil(maxPairDist));
  const grid = new Map<string, number[]>();
  for (let i = 0; i < endpoints.length; i += 1) {
    const ep = endpoints[i]!;
    const key = `${Math.floor(ep.x / cellSize)}_${Math.floor(ep.y / cellSize)}`;
    const bucket = grid.get(key);
    if (bucket) bucket.push(i);
    else grid.set(key, [i]);
  }

  // Pass 1: pair facing dangling endpoints across open gaps.
  for (let i = 0; i < endpoints.length; i += 1) {
    if (paired[i]) continue;
    const a = endpoints[i]!;
    const gx = Math.floor(a.x / cellSize);
    const gy = Math.floor(a.y / cellSize);

    let bestJ = -1;
    let bestScore = Infinity;

    for (let oy = -1; oy <= 1; oy += 1) {
      for (let ox = -1; ox <= 1; ox += 1) {
        const list = grid.get(`${gx + ox}_${gy + oy}`);
        if (!list) continue;
        for (let idx = 0; idx < list.length; idx += 1) {
          const j = list[idx]!;
          if (j <= i || paired[j]) continue;
          const b = endpoints[j]!;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy);
          if (dist < 1.5 || dist > maxPairDist) continue;
          const ux = dx / dist;
          const uy = dy / dist;
          const dotA = a.tx * ux + a.ty * uy;
          const dotB = -(b.tx * ux + b.ty * uy);
          if (dotA < cosPairCone || dotB < cosPairCone) continue;

          // Score prefers short distances and straight collinear alignment.
          const alignPenalty = (2 - dotA - dotB) * 6;
          const score = dist + alignPenalty;
          if (score < bestScore) {
            bestScore = score;
            bestJ = j;
          }
        }
      }
    }

    if (bestJ >= 0) {
      const b = endpoints[bestJ]!;
      paired[i] = 1;
      paired[bestJ] = 1;
      drawVirtualSegment(walls, width, height, a.x, a.y, b.x, b.y);
    }
  }

  // Pass 2: cast tangent rays from remaining unpaired tips to catch T-junction gaps.
  const fanAngles = [0, -0.22, 0.22];
  for (let i = 0; i < endpoints.length; i += 1) {
    if (paired[i]) continue;
    const ep = endpoints[i]!;

    let bestHitX = -1;
    let bestHitY = -1;
    let bestDist = Infinity;

    for (let f = 0; f < fanAngles.length; f += 1) {
      const angle = fanAngles[f]!;
      const ca = Math.cos(angle);
      const sa = Math.sin(angle);
      const rx = ep.tx * ca - ep.ty * sa;
      const ry = ep.tx * sa + ep.ty * ca;

      let leftOwnInk = false;
      for (let step = 1; step <= Math.ceil(maxRayDist); step += 1) {
        const px = Math.round(ep.x + rx * step);
        const py = Math.round(ep.y + ry * step);
        if (px < 0 || px >= width || py < 0 || py >= height) break;
        const onInk = inkMask[py * width + px] === 1;
        if (!onInk) {
          leftOwnInk = true;
          continue;
        }
        if (leftOwnInk) {
          const penalty = f === 0 ? 0 : 1.5;
          if (step + penalty < bestDist) {
            bestDist = step + penalty;
            bestHitX = px;
            bestHitY = py;
          }
          break;
        }
      }
    }

    if (bestHitX >= 0) {
      drawVirtualSegment(walls, width, height, ep.x, ep.y, bestHitX, bestHitY);
    }
  }

  return walls;
}
