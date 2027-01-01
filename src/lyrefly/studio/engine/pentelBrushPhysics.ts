/**
 * Physical ink brush kinematics — led by the Pentel Pocket Brush Pen (GFKP).
 *
 * Models real synthetic nylon bristle dynamics instead of stamping uniform circles:
 *  - Bristle tip spring-damper lag behind the stylus handle (silky S-curves)
 *  - Soft-knee pressure splay (pinpoint hairline -> lush expressive belly)
 *  - Velocity-driven taper snap on quick lift + pigment pooling on slow turns
 *  - Multi-filament dry-brush bristle split at high speed / tilt / light pressure
 *  - Deterministic paper-tooth grain modulation
 */
import type { BrushPhysicsParams, BrushPreset, InputSample } from '../types';

export const BUILT_IN_BRUSHES: BrushPreset[] = [
  {
    id: 'pentel-pocket-brush',
    name: 'Pentel Pocket Brush',
    kind: 'pentel-brush',
    subtitle: 'Springy nylon bristles, razor taper, dry-brush flicks',
    builtIn: true,
    params: {
      size: 24,
      minSizeRatio: 0.045,
      opacity: 1,
      pressureCurve: 1.45,
      bristleSpring: 0.42,
      taperSnap: 0.72,
      dryBrush: 0.58,
      bristleCount: 7,
      paperTooth: 0.22,
      inkPool: 0.16,
      spacing: 0.12,
      scatter: 0,
      tiltExpand: 0.45,
    },
  },
  {
    id: 'g-pen-dip',
    name: 'G-Pen Dip Nib',
    kind: 'g-pen',
    subtitle: 'Split-tine steel flex, crisp comic line weight',
    builtIn: true,
    params: {
      size: 14,
      minSizeRatio: 0.08,
      opacity: 1,
      pressureCurve: 1.65,
      bristleSpring: 0.78,
      taperSnap: 0.55,
      dryBrush: 0.12,
      bristleCount: 3,
      paperTooth: 0.18,
      inkPool: 0.2,
      spacing: 0.1,
      scatter: 0,
      tiltExpand: 0.15,
    },
  },
  {
    id: 'slant-tooth-ink',
    name: 'Paper-Tooth Ink',
    kind: 'tooth-ink',
    subtitle: 'Steady graphic pen with organic print-paper tooth',
    builtIn: true,
    params: {
      size: 8,
      minSizeRatio: 0.52,
      opacity: 1,
      pressureCurve: 1.15,
      bristleSpring: 0.88,
      taperSnap: 0.28,
      dryBrush: 0.18,
      bristleCount: 4,
      paperTooth: 0.42,
      inkPool: 0.08,
      spacing: 0.12,
      scatter: 0,
      tiltExpand: 0.1,
    },
  },
  {
    id: 'non-photo-pencil',
    name: 'Rough Pencil',
    kind: 'blue-pencil',
    subtitle: 'Dry tilt-shaded graphite for roughs and thumbnails',
    builtIn: true,
    params: {
      size: 10,
      minSizeRatio: 0.25,
      opacity: 0.68,
      pressureCurve: 1.25,
      bristleSpring: 0.85,
      taperSnap: 0.35,
      dryBrush: 0.7,
      bristleCount: 6,
      paperTooth: 0.68,
      inkPool: 0,
      spacing: 0.15,
      scatter: 0.12,
      tiltExpand: 0.75,
    },
  },
  {
    id: 'clean-ink-eraser',
    name: 'Ink Eraser',
    kind: 'eraser',
    subtitle: 'Crisp carving eraser for tightening lines and flats',
    builtIn: true,
    params: {
      size: 26,
      minSizeRatio: 0.35,
      opacity: 1,
      pressureCurve: 1.0,
      bristleSpring: 0.9,
      taperSnap: 0.2,
      dryBrush: 0,
      bristleCount: 1,
      paperTooth: 0,
      inkPool: 0,
      spacing: 0.12,
      scatter: 0,
      tiltExpand: 0,
    },
  },
];

export interface BristleStrokeState {
  tipX: number;
  tipY: number;
  prevTipX: number;
  prevTipY: number;
  prevWidth: number;
  prevTimestamp: number;
  smoothedPressure: number;
  smoothedVelocity: number;
  heading: number;
  distanceTravelled: number;
  /** Persistent per-filament ink load [0..1] for Pentel dry-brush streaks. */
  filamentLoads: number[];
  started: boolean;
}

export interface RenderedDab {
  x: number;
  y: number;
  radiusX: number;
  radiusY: number;
  angle: number;
  alpha: number;
}

export interface StrokeSegmentRenderPlan {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  fromRadius: number;
  toRadius: number;
  angle: number;
  alpha: number;
  /** Optional individual dry-brush nylon sub-filaments. */
  filaments: Array<{
    fromX: number;
    fromY: number;
    toX: number;
    toY: number;
    radius: number;
    alpha: number;
  }>;
  /** Subtle ink pool dot at start/slow turn. */
  poolDot?: { x: number; y: number; radius: number; alpha: number };
}

/** Deterministic spatial paper grain [0..1] without allocating a noise texture. */
export function samplePaperGrain(x: number, y: number): number {
  const gx = Math.floor(x * 0.72);
  const gy = Math.floor(y * 0.72);
  let n = Math.imul(gx, 374761393) ^ Math.imul(gy, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  n ^= n >>> 16;
  return (n >>> 0) / 4294967295;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function createBristleState(sample: InputSample, params: BrushPhysicsParams): BristleStrokeState {
  const count = Math.max(1, Math.round(params.bristleCount));
  const initialPressure = sample.pointerType === 'pen' ? clamp(sample.pressure, 0.02, 1) : 0.55;
  const startWidth = computeBrushWidth(initialPressure, 0, sample.altitude, params, 'pentel-brush');
  return {
    tipX: sample.x,
    tipY: sample.y,
    prevTipX: sample.x,
    prevTipY: sample.y,
    prevWidth: startWidth * 0.55,
    prevTimestamp: sample.timestamp,
    smoothedPressure: initialPressure,
    smoothedVelocity: 0,
    heading: sample.azimuth || 0,
    distanceTravelled: 0,
    filamentLoads: Array.from({ length: count }, (_, i) => {
      // Outer bristles dry slightly faster than the core belly, just like a real Pentel brush.
      const centerDist = count <= 1 ? 0 : Math.abs((i / (count - 1)) * 2 - 1);
      return 1 - centerDist * 0.18;
    }),
    started: true,
  };
}

/**
 * Computes live stroke diameter in canvas pixels from pressure, speed, and tilt.
 * Pure function — unit-tested directly against Pentel dynamic-range invariants.
 */
export function computeBrushWidth(
  pressure: number,
  velocityPxPerMs: number,
  altitudeRad: number,
  params: BrushPhysicsParams,
  kind: BrushPreset['kind'],
): number {
  const p = clamp(pressure, 0.01, 1);
  const curved = Math.pow(p, Math.max(0.4, params.pressureCurve));
  const minW = Math.max(0.45, params.size * clamp(params.minSizeRatio, 0.02, 1));
  let width = minW + (params.size - minW) * curved;

  // Velocity-driven taper snap: fast flick lifts the bristle belly into a razor point.
  const speedNorm = clamp(velocityPxPerMs / 2.6, 0, 1);
  const velocityThinning = 1 - params.taperSnap * 0.58 * speedNorm * speedNorm;
  width *= clamp(velocityThinning, 0.18, 1);

  // Slow-turn / pause ink pooling (subtle rich belly on dip pen & Pentel).
  if (params.inkPool > 0 && velocityPxPerMs < 0.18) {
    const slowFactor = 1 - velocityPxPerMs / 0.18;
    width *= 1 + params.inkPool * 0.35 * slowFactor * curved;
  }

  // Stylus tilt expansion (lying the Pentel brush or graphite pencil flat).
  const tiltFactor = clamp(1 - altitudeRad / (Math.PI / 2), 0, 1);
  if (params.tiltExpand > 0 && tiltFactor > 0.12) {
    const scale = kind === 'blue-pencil' ? 1.55 : 0.7;
    width *= 1 + tiltFactor * params.tiltExpand * scale;
  }

  return Math.max(0.4, width);
}

/**
 * Advances the physical brush simulation by one coalesced pointer sample and returns
 * the geometry to draw on the active tile layer.
 */
export function stepBrushPhysics(
  state: BristleStrokeState,
  sample: InputSample,
  params: BrushPhysicsParams,
  kind: BrushPreset['kind'],
): StrokeSegmentRenderPlan | null {
  const dx = sample.x - state.tipX;
  const dy = sample.y - state.tipY;
  const rawDist = Math.hypot(dx, dy);
  if (rawDist < 0.15) return null;

  const dt = Math.max(1, sample.timestamp - state.prevTimestamp);
  const instVelocity = rawDist / dt;
  state.smoothedVelocity = state.smoothedVelocity * 0.65 + instVelocity * 0.35;

  // Mouse fallback synthesizes natural expressive pressure from velocity so desktop feels great too.
  const rawPressure =
    sample.pointerType === 'pen'
      ? clamp(sample.pressure, 0.015, 1)
      : clamp(0.72 - state.smoothedVelocity * 0.18, 0.18, 0.85);
  state.smoothedPressure = state.smoothedPressure * 0.45 + rawPressure * 0.55;

  // Spring-damper bristle tip lag: handle leads, nylon tip follows smoothly along the bend.
  const spring = clamp(params.bristleSpring, 0.15, 1);
  const lagBlend = Math.min(1, spring + (1 - spring) * clamp(rawDist / 28, 0, 0.65));
  const nextTipX = state.tipX + dx * lagBlend;
  const nextTipY = state.tipY + dy * lagBlend;

  const stepDx = nextTipX - state.tipX;
  const stepDy = nextTipY - state.tipY;
  const stepDist = Math.hypot(stepDx, stepDy);
  if (stepDist < 0.1) return null;

  const nextHeading = Math.atan2(stepDy, stepDx);
  const nextWidth = computeBrushWidth(
    state.smoothedPressure,
    state.smoothedVelocity,
    sample.altitude,
    params,
    kind,
  );

  // Subtle G-pen pull-direction modulation (downstrokes flex tines wider than cross-strokes).
  let directedWidth = nextWidth;
  if (kind === 'g-pen') {
    const nibAxis = ((sample.twist || 0) * Math.PI) / 180 + Math.PI * 0.35;
    const flexAlignment = Math.abs(Math.sin(nextHeading - nibAxis));
    directedWidth *= 0.72 + 0.38 * flexAlignment;
  }

  // Compute dry-brush split intensity (Pentel flicks, angled strokes, graphite pencil).
  const tiltFactor = clamp(1 - sample.altitude / (Math.PI / 2), 0, 1);
  const speedFactor = clamp((state.smoothedVelocity - 0.55) / 1.9, 0, 1);
  const drySignal =
    params.dryBrush *
    clamp(
      kind === 'blue-pencil'
        ? 0.55 + tiltFactor * 0.45
        : speedFactor * 0.75 + tiltFactor * 0.45 + (1 - state.smoothedPressure) * 0.2,
      0,
      1,
    );

  const filaments: StrokeSegmentRenderPlan['filaments'] = [];
  const perpX = -Math.sin(nextHeading);
  const perpY = Math.cos(nextHeading);
  const fromR = state.prevWidth * 0.5;
  const toR = directedWidth * 0.5;

  if (drySignal > 0.22 && params.bristleCount > 1 && kind !== 'eraser') {
    const count = state.filamentLoads.length;
    const spread = Math.max(fromR, toR) * 0.88;
    for (let i = 0; i < count; i += 1) {
      const t = count <= 1 ? 0 : (i / (count - 1)) * 2 - 1;
      // Outer nylon strands separate and lose ink first during fast flicks.
      const grain = samplePaperGrain(nextTipX + i * 19.3, nextTipY + i * 11.7);
      const drain = drySignal * (0.04 + Math.abs(t) * 0.09) * (stepDist / 14);
      const refill = (1 - drySignal) * 0.14;
      state.filamentLoads[i] = clamp((state.filamentLoads[i] ?? 1) - drain + refill, 0.05, 1);

      const load = state.filamentLoads[i] ?? 1;
      if (grain > load + 0.18) continue;

      const offset = t * spread;
      const strandRadius = Math.max(0.45, (toR / Math.max(2, count * 0.48)) * (0.55 + 0.45 * load));
      filaments.push({
        fromX: state.tipX + perpX * offset,
        fromY: state.tipY + perpY * offset,
        toX: nextTipX + perpX * offset,
        toY: nextTipY + perpY * offset,
        radius: strandRadius,
        alpha: clamp(params.opacity * (0.45 + 0.55 * load), 0.08, 1),
      });
    }
  }

  // Main continuous ink core attenuates smoothly as dry-brush filaments take over.
  const coreAlpha =
    kind === 'blue-pencil'
      ? clamp(params.opacity * (0.35 + 0.4 * state.smoothedPressure), 0.08, 0.85)
      : clamp(params.opacity * (1 - drySignal * 0.72), 0.12, 1);

  const plan: StrokeSegmentRenderPlan = {
    fromX: state.tipX,
    fromY: state.tipY,
    toX: nextTipX,
    toY: nextTipY,
    fromRadius: fromR,
    toRadius: toR,
    angle: nextHeading,
    alpha: coreAlpha,
    filaments,
  };

  // Subtle ink pool on stroke start or sharp slow corner.
  if (params.inkPool > 0.04 && kind !== 'eraser' && state.distanceTravelled < params.size * 0.35) {
    plan.poolDot = {
      x: state.tipX,
      y: state.tipY,
      radius: Math.max(0.6, fromR * (1 + params.inkPool * 0.25)),
      alpha: clamp(params.opacity * 0.85, 0.2, 1),
    };
  }

  state.prevTipX = state.tipX;
  state.prevTipY = state.tipY;
  state.tipX = nextTipX;
  state.tipY = nextTipY;
  state.prevWidth = directedWidth;
  state.prevTimestamp = sample.timestamp;
  state.heading = nextHeading;
  state.distanceTravelled += stepDist;

  return plan;
}

/**
 * Produces the razor taper tail when the stylus lifts off glass (Pentel snap).
 */
export function buildLiftTaperPlan(
  state: BristleStrokeState,
  params: BrushPhysicsParams,
  kind: BrushPreset['kind'],
): StrokeSegmentRenderPlan | null {
  if (params.taperSnap < 0.1 || state.distanceTravelled < 2 || kind === 'eraser') return null;
  const tailLen = clamp(state.smoothedVelocity * 7 * params.taperSnap, 1.5, params.size * 1.4);
  if (tailLen < 1.2) return null;
  const toX = state.tipX + Math.cos(state.heading) * tailLen;
  const toY = state.tipY + Math.sin(state.heading) * tailLen;
  return {
    fromX: state.tipX,
    fromY: state.tipY,
    toX,
    toY,
    fromRadius: state.prevWidth * 0.48,
    toRadius: Math.max(0.25, params.size * params.minSizeRatio * 0.35),
    angle: state.heading,
    alpha: clamp(params.opacity * 0.9, 0.2, 1),
    filaments: [],
  };
}

/**
 * Draws one smooth variable-width capsule segment + optional dry-brush filaments
 * and paper-tooth edge texture onto a 2D rendering context (local tile space).
 */
export function paintSegmentToContext(
  ctx: CanvasRenderingContext2D,
  plan: StrokeSegmentRenderPlan,
  color: string,
  params: BrushPhysicsParams,
  kind: BrushPreset['kind'],
  offsetX = 0,
  offsetY = 0,
): void {
  const x0 = plan.fromX - offsetX;
  const y0 = plan.fromY - offsetY;
  const x1 = plan.toX - offsetX;
  const y1 = plan.toY - offsetY;
  const dist = Math.hypot(x1 - x0, y1 - y0);
  const stepPx = Math.max(0.6, Math.min(plan.fromRadius, plan.toRadius) * 0.38);
  const steps = Math.max(1, Math.ceil(dist / stepPx));

  ctx.save();
  if (kind === 'eraser') {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = '#000000';
  } else {
    ctx.fillStyle = color;
  }

  // Variable-width tapered core capsule (interpolated discs eliminate polygon kink seams).
  if (plan.alpha > 0.01) {
    ctx.globalAlpha = plan.alpha;
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const cx = x0 + (x1 - x0) * t;
      const cy = y0 + (y1 - y0) * t;
      let r = plan.fromRadius + (plan.toRadius - plan.fromRadius) * t;

      // Subtle paper-tooth micro-modulation along the stroke edge.
      if (params.paperTooth > 0.02 && kind !== 'eraser') {
        const grain = samplePaperGrain(cx + offsetX, cy + offsetY);
        r *= 1 - params.paperTooth * 0.28 * (grain - 0.3);
        if (kind === 'blue-pencil' && grain > 0.72) continue;
      }

      if (r < 0.22) continue;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Dry-brush nylon sub-filaments.
  if (plan.filaments.length > 0 && kind !== 'eraser') {
    ctx.strokeStyle = color;
    ctx.lineCap = 'round';
    for (const f of plan.filaments) {
      ctx.globalAlpha = f.alpha;
      ctx.lineWidth = Math.max(0.6, f.radius * 2);
      ctx.beginPath();
      ctx.moveTo(f.fromX - offsetX, f.fromY - offsetY);
      ctx.lineTo(f.toX - offsetX, f.toY - offsetY);
      ctx.stroke();
    }
  }

  // Start/slow-turn ink pooling.
  if (plan.poolDot && kind !== 'eraser') {
    ctx.globalAlpha = plan.poolDot.alpha;
    ctx.beginPath();
    ctx.arc(plan.poolDot.x - offsetX, plan.poolDot.y - offsetY, plan.poolDot.radius, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}
