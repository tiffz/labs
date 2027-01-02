/**
 * Seamless bilinear bristol paper tooth heightmap + exact external-bitangent
 * swept capsule renderer for physical ink brushes.
 */
import type { BrushPhysicsParams, BrushPreset } from '../types';
import type { StrokeSegmentRenderPlan } from './pentelBrushPhysics';

const GRAIN_SIZE = 256;
const GRAIN_MASK = GRAIN_SIZE - 1;
let cachedBristolGrain: Float32Array | null = null;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function hash2dPeriodic(ix: number, iy: number, period: number, seed: number): number {
  const px = ((ix % period) + period) % period;
  const py = ((iy % period) + period) % period;
  let n = Math.imul(px + seed * 31, 374761393) ^ Math.imul(py + seed * 17, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  n ^= n >>> 16;
  return (n >>> 0) / 4294967295;
}

function periodicValueNoise(x: number, y: number, period: number, seed: number): number {
  const fx = Math.floor(x);
  const fy = Math.floor(y);
  const tx = x - fx;
  const ty = y - fy;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const n00 = hash2dPeriodic(fx, fy, period, seed);
  const n10 = hash2dPeriodic(fx + 1, fy, period, seed);
  const n01 = hash2dPeriodic(fx, fy + 1, period, seed);
  const n11 = hash2dPeriodic(fx + 1, fy + 1, period, seed);
  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function getBristolGrainTable(): Float32Array {
  if (cachedBristolGrain) return cachedBristolGrain;
  const table = new Float32Array(GRAIN_SIZE * GRAIN_SIZE);
  let minV = Infinity;
  let maxV = -Infinity;
  for (let y = 0; y < GRAIN_SIZE; y += 1) {
    for (let x = 0; x < GRAIN_SIZE; x += 1) {
      const o1 = periodicValueNoise((x / GRAIN_SIZE) * 16, (y / GRAIN_SIZE) * 16, 16, 1);
      const o2 = periodicValueNoise((x / GRAIN_SIZE) * 48, (y / GRAIN_SIZE) * 48, 48, 2);
      const o3 = periodicValueNoise((x / GRAIN_SIZE) * 128, (y / GRAIN_SIZE) * 128, 128, 3);
      const fiber = periodicValueNoise((x / GRAIN_SIZE) * 32, (y / GRAIN_SIZE) * 96, 96, 4);
      const v = o1 * 0.42 + o2 * 0.34 + o3 * 0.16 + fiber * 0.08;
      table[y * GRAIN_SIZE + x] = v;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
  }
  const span = Math.max(1e-5, maxV - minV);
  for (let i = 0; i < table.length; i += 1) {
    table[i] = (table[i]! - minV) / span;
  }
  cachedBristolGrain = table;
  return table;
}

/**
 * Smooth, deterministic, canvas-space bilinear bristol paper tooth height in [0, 1].
 * Seamless across tile boundaries with zero nearest-neighbor stair-stepping when zoomed.
 */
export function samplePaperGrain(x: number, y: number): number {
  const table = getBristolGrainTable();
  const sx = x * 0.55;
  const sy = y * 0.55;
  const fx = Math.floor(sx);
  const fy = Math.floor(sy);
  const tx = sx - fx;
  const ty = sy - fy;
  const x0 = fx & GRAIN_MASK;
  const y0 = fy & GRAIN_MASK;
  const x1 = (x0 + 1) & GRAIN_MASK;
  const y1 = (y0 + 1) & GRAIN_MASK;
  const v00 = table[y0 * GRAIN_SIZE + x0]!;
  const v10 = table[y0 * GRAIN_SIZE + x1]!;
  const v01 = table[y1 * GRAIN_SIZE + x0]!;
  const v11 = table[y1 * GRAIN_SIZE + x1]!;
  const vx0 = v00 + (v10 - v00) * tx;
  const vx1 = v01 + (v11 - v01) * tx;
  return vx0 + (vx1 - vx0) * ty;
}

/** Draws an exact external-bitangent swept capsule connecting two circles (zero scallop seams). */
function fillSweptCapsule(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  r0: number,
  x1: number,
  y1: number,
  r1: number,
): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  const maxR = Math.max(r0, r1);
  if (maxR < 0.2) return;

  ctx.beginPath();
  if (dist <= Math.abs(r1 - r0) + 0.02) {
    const cx = r0 >= r1 ? x0 : x1;
    const cy = r0 >= r1 ? y0 : y1;
    ctx.arc(cx, cy, maxR, 0, Math.PI * 2);
  } else {
    const theta = Math.atan2(dy, dx);
    const beta = Math.acos(clamp((r0 - r1) / dist, -1, 1));
    ctx.arc(x0, y0, Math.max(0.2, r0), theta + beta, theta + Math.PI * 2 - beta, false);
    ctx.arc(x1, y1, Math.max(0.2, r1), theta - beta, theta + beta, false);
    ctx.closePath();
  }
  ctx.fill();
}

function parseHexRgb(color: string): [number, number, number] {
  const clean = color.replace('#', '');
  const full = clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean.slice(0, 6);
  const n = parseInt(full, 16);
  if (!Number.isFinite(n)) return [23, 23, 23];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function paintAirbrushSegment(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  r0: number,
  x1: number,
  y1: number,
  r1: number,
  color: string,
  baseAlpha: number,
  spacingRatio: number,
): void {
  const [r, g, b] = parseHexRgb(color);
  const dist = Math.hypot(x1 - x0, y1 - y0);
  const avgR = Math.max(1.5, (r0 + r1) * 0.5);
  const step = Math.max(2, avgR * clamp(spacingRatio, 0.14, 0.45));
  const count = Math.max(1, Math.ceil(dist / step));
  // Overlap-compensated Gaussian dab alpha: prevents overlapping stamps from saturating into a hard pill silhouette.
  const overlap = count > 1 ? Math.max(1, (avgR * 2) / step) : 1;
  const dabAlpha = clamp((baseAlpha * 0.72) / Math.sqrt(overlap), 0.025, 0.44);

  for (let i = 0; i <= count; i += 1) {
    const t = i / count;
    const cx = x0 + (x1 - x0) * t;
    const cy = y0 + (y1 - y0) * t;
    const rad = Math.max(1.5, r0 + (r1 - r0) * t);
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
    grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${dabAlpha.toFixed(3)})`);
    grad.addColorStop(0.22, `rgba(${r}, ${g}, ${b}, ${(dabAlpha * 0.72).toFixed(3)})`);
    grad.addColorStop(0.45, `rgba(${r}, ${g}, ${b}, ${(dabAlpha * 0.36).toFixed(3)})`);
    grad.addColorStop(0.68, `rgba(${r}, ${g}, ${b}, ${(dabAlpha * 0.13).toFixed(3)})`);
    grad.addColorStop(0.86, `rgba(${r}, ${g}, ${b}, ${(dabAlpha * 0.03).toFixed(3)})`);
    grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Paints one smooth swept variable-width capsule + dry-brush filaments + paper tooth
 * onto a tile or stroke-scratch context (local tile coordinates).
 *
 * When `inStrokeScratch` is true, draws pigment at stroke-local coverage so layer
 * opacity (`params.opacity`) is applied once when compositing onto the tile (zero beading).
 */
export function paintSegmentToContext(
  ctx: CanvasRenderingContext2D,
  plan: StrokeSegmentRenderPlan,
  color: string,
  params: BrushPhysicsParams,
  kind: BrushPreset['kind'],
  offsetX = 0,
  offsetY = 0,
  inStrokeScratch = false,
): void {
  const x0 = plan.fromX - offsetX;
  const y0 = plan.fromY - offsetY;
  const x1 = plan.toX - offsetX;
  const y1 = plan.toY - offsetY;
  const opacityScale = inStrokeScratch ? 1 : params.opacity;

  ctx.save();
  if (kind === 'airbrush') {
    paintAirbrushSegment(
      ctx,
      x0,
      y0,
      plan.fromRadius,
      x1,
      y1,
      plan.toRadius,
      color,
      plan.alpha * opacityScale,
      params.spacing,
    );
    ctx.restore();
    return;
  }

  if (kind === 'eraser' && !inStrokeScratch) {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = '#000000';
  } else {
    ctx.fillStyle = kind === 'eraser' ? '#000000' : color;
  }

  let r0 = plan.fromRadius;
  let r1 = plan.toRadius;
  let skipPencilGrain = false;

  if (params.paperTooth > 0.02 && kind !== 'eraser') {
    const g0 = samplePaperGrain(plan.fromX, plan.fromY);
    const g1 = samplePaperGrain(plan.toX, plan.toY);
    r0 *= 1 - params.paperTooth * 0.24 * (g0 - 0.35);
    r1 *= 1 - params.paperTooth * 0.24 * (g1 - 0.35);
    if (kind === 'blue-pencil' && (g0 + g1) * 0.5 > 0.72) {
      skipPencilGrain = true;
    }
  }

  if (plan.alpha > 0.01 && !skipPencilGrain) {
    ctx.globalAlpha = clamp(plan.alpha * opacityScale, 0.02, 1);
    fillSweptCapsule(ctx, x0, y0, r0, x1, y1, r1);
  }

  if (plan.filaments.length > 0 && kind !== 'eraser') {
    ctx.strokeStyle = color;
    ctx.lineCap = 'round';
    for (const f of plan.filaments) {
      ctx.globalAlpha = clamp(f.alpha * opacityScale, 0.05, 1);
      ctx.lineWidth = Math.max(0.6, f.radius * 2);
      ctx.beginPath();
      ctx.moveTo(f.fromX - offsetX, f.fromY - offsetY);
      ctx.lineTo(f.toX - offsetX, f.toY - offsetY);
      ctx.stroke();
    }
  }

  if (plan.poolDot && kind !== 'eraser') {
    ctx.globalAlpha = clamp(plan.poolDot.alpha * opacityScale, 0.1, 1);
    ctx.beginPath();
    ctx.arc(plan.poolDot.x - offsetX, plan.poolDot.y - offsetY, plan.poolDot.radius, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}
