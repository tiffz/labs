/**
 * Physical ink brush kinematics — led by the Pentel Pocket Brush Pen (GFKP).
 *
 * Models real synthetic nylon bristle dynamics with continuous time/arc-length
 * integration so strokes look identical at 60 Hz (mouse), 120 Hz, and 240 Hz (Apple Pencil):
 *  - Bristle tip exponential spring lag over arc length (silky S-curves, sample-rate invariant)
 *  - Soft-knee pressure splay (pinpoint hairline -> lush expressive belly)
 *  - Velocity-driven taper snap on quick lift + pigment pooling on slow turns
 *  - Multi-filament dry-brush bristle split integrated over distance traveled
 *  - Seamless 256x256 bilinearly sampled bristol paper tooth heightmap (zero aliasing)
 *  - Exact external-bitangent swept capsule geometry (10x faster, zero caterpillar beading)
 */
import type { BrushPhysicsParams, BrushPreset, InputSample } from '../types';
import { samplePaperGrain } from './brushStrokeRenderer';

export { paintSegmentToContext, samplePaperGrain } from './brushStrokeRenderer';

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
    id: 'soft-airbrush',
    name: 'Soft Airbrush',
    kind: 'airbrush',
    subtitle: 'Feathered glow for starlight halos, blush, and soft light',
    builtIn: true,
    params: {
      size: 120,
      minSizeRatio: 0.22,
      opacity: 0.45,
      pressureCurve: 1.2,
      bristleSpring: 0.85,
      taperSnap: 0.15,
      dryBrush: 0,
      bristleCount: 1,
      paperTooth: 0,
      inkPool: 0,
      spacing: 0.18,
      scatter: 0,
      tiltExpand: 0.35,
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
  handleX: number;
  handleY: number;
  prevSample: InputSample;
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

export interface StrokeSegmentRenderPlan {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  fromRadius: number;
  toRadius: number;
  angle: number;
  /** Per-segment ink coverage [0..1] inside the stroke scratch buffer (layer opacity applied once on composite). */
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

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function safeFinite(v: number, fallback: number): number {
  return Number.isFinite(v) ? v : fallback;
}

export function createBristleState(
  sample: InputSample,
  params: BrushPhysicsParams,
  kind: BrushPreset['kind'] = 'pentel-brush',
): BristleStrokeState {
  const count = Math.max(1, Math.round(params.bristleCount));
  const x = safeFinite(sample.x, 0);
  const y = safeFinite(sample.y, 0);
  const ts = safeFinite(sample.timestamp, 0);
  const alt = safeFinite(sample.altitude, Math.PI / 2);
  const az = safeFinite(sample.azimuth, 0);
  const isPen = sample.pointerType === 'pen';
  const initialPressure = isPen ? clamp(safeFinite(sample.pressure, 0.5), 0.02, 1) : 0.55;
  const initialVelocity = isPen ? 0 : 0.2;
  const startWidth = computeBrushWidth(initialPressure, initialVelocity, alt, params, kind);
  return {
    tipX: x,
    tipY: y,
    prevTipX: x,
    prevTipY: y,
    handleX: x,
    handleY: y,
    prevSample: { ...sample, x, y, timestamp: ts, altitude: alt, azimuth: az, pressure: initialPressure },
    prevWidth: startWidth * 0.6,
    prevTimestamp: ts,
    smoothedPressure: initialPressure,
    smoothedVelocity: initialVelocity,
    heading: az,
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
  const p = clamp(safeFinite(pressure, 0.5), 0.01, 1);
  const v = Math.max(0, safeFinite(velocityPxPerMs, 0));
  const alt = clamp(safeFinite(altitudeRad, Math.PI / 2), 0, Math.PI / 2);

  const curved = Math.pow(p, Math.max(0.4, params.pressureCurve));
  const minW = Math.max(0.45, params.size * clamp(params.minSizeRatio, 0.02, 1));
  let width = minW + (params.size - minW) * curved;

  // Velocity-driven taper snap: fast flick lifts the bristle belly into a razor point.
  const speedNorm = clamp(v / 2.6, 0, 1);
  const velocityThinning = 1 - params.taperSnap * 0.58 * speedNorm * speedNorm;
  width *= clamp(velocityThinning, 0.18, 1);

  // Slow-turn / pause ink pooling (subtle rich belly on dip pen & Pentel).
  if (params.inkPool > 0 && v < 0.18) {
    const slowFactor = 1 - v / 0.18;
    width *= 1 + params.inkPool * 0.35 * slowFactor * curved;
  }

  // Stylus tilt expansion (lying the Pentel brush or graphite pencil flat).
  const tiltFactor = clamp(1 - alt / (Math.PI / 2), 0, 1);
  if (params.tiltExpand > 0 && tiltFactor > 0.12) {
    const scale = kind === 'blue-pencil' ? 1.55 : 0.7;
    width *= 1 + tiltFactor * params.tiltExpand * scale;
  }

  return Math.max(0.4, width);
}

const MAX_SUBSTEP_PX = 2.0;
const VELOCITY_TAU_MS = 18;
const PRESSURE_TAU_MS = 7;

/**
 * Advances the physical brush simulation by one coalesced pointer sample using
 * continuous dt/arc-length integration so 60 Hz, 120 Hz, and 240 Hz inputs
 * produce consistent width, lag, and dry-brush splits.
 */
export function advanceBrushStroke(
  state: BristleStrokeState,
  rawSample: InputSample,
  params: BrushPhysicsParams,
  kind: BrushPreset['kind'],
): StrokeSegmentRenderPlan[] {
  const sx = safeFinite(rawSample.x, state.handleX);
  const sy = safeFinite(rawSample.y, state.handleY);
  const sts = Math.max(state.prevTimestamp, safeFinite(rawSample.timestamp, state.prevTimestamp));
  const salt = clamp(safeFinite(rawSample.altitude, Math.PI / 2), 0, Math.PI / 2);
  const saz = safeFinite(rawSample.azimuth, state.heading);
  const stwist = safeFinite(rawSample.twist, 0);

  const hDx = sx - state.handleX;
  const hDy = sy - state.handleY;
  const handleDist = Math.hypot(hDx, hDy);
  const totalDt = sts - state.prevTimestamp;
  if (handleDist < 0.12) {
    state.prevTimestamp = sts;
    return [];
  }

  const prev = state.prevSample;
  const instVelocity = totalDt > 0.05 ? handleDist / totalDt : state.smoothedVelocity;
  const substeps = Math.max(1, Math.min(160, Math.ceil(handleDist / MAX_SUBSTEP_PX)));
  const subDist = handleDist / substeps;
  const subDt = Math.max(0.25, totalDt > 0 ? totalDt / substeps : subDist / Math.max(0.2, instVelocity || 0.5));

  const spring = clamp(params.bristleSpring, 0.15, 1);
  // Characteristic spring lag distance in canvas px (spring=1 -> instant; spring=0.42 -> silky Pentel bend).
  const lagLen = (1 - spring) * Math.max(4, params.size) * 0.55;
  const alphaV = 1 - Math.exp(-subDt / VELOCITY_TAU_MS);
  const alphaP = 1 - Math.exp(-subDt / PRESSURE_TAU_MS);

  const plans: StrokeSegmentRenderPlan[] = [];
  const startHandleX = state.handleX;
  const startHandleY = state.handleY;

  for (let s = 1; s <= substeps; s += 1) {
    const u = s / substeps;
    const subHx = startHandleX + hDx * u;
    const subHy = startHandleY + hDy * u;
    const subAlt = prev.altitude + (salt - prev.altitude) * u;
    const subTwist = prev.twist + (stwist - prev.twist) * u;

    state.smoothedVelocity += (instVelocity - state.smoothedVelocity) * alphaV;

    const interpPressure =
      rawSample.pointerType === 'pen'
        ? clamp(prev.pressure + (clamp(safeFinite(rawSample.pressure, 0.5), 0.015, 1) - prev.pressure) * u, 0.015, 1)
        : clamp(0.76 - state.smoothedVelocity * 0.08, 0.42, 0.85);
    state.smoothedPressure += (interpPressure - state.smoothedPressure) * alphaP;

    const dx = subHx - state.tipX;
    const dy = subHy - state.tipY;
    const toHandleDist = Math.hypot(dx, dy);
    const follow = lagLen < 0.25 ? 1 : 1 - Math.exp(-Math.max(subDist, toHandleDist * 0.12) / lagLen);
    const nextTipX = state.tipX + dx * follow;
    const nextTipY = state.tipY + dy * follow;

    const stepDx = nextTipX - state.tipX;
    const stepDy = nextTipY - state.tipY;
    const stepDist = Math.hypot(stepDx, stepDy);
    if (stepDist < 0.08) continue;

    const nextHeading = Math.atan2(stepDy, stepDx);
    const nextWidth = computeBrushWidth(
      state.smoothedPressure,
      state.smoothedVelocity,
      subAlt,
      params,
      kind,
    );

    // Subtle G-pen pull-direction modulation (downstrokes flex tines wider than cross-strokes).
    let directedWidth = nextWidth;
    if (kind === 'g-pen') {
      const nibAxis = (subTwist * Math.PI) / 180 + Math.PI * 0.35;
      const flexAlignment = Math.abs(Math.sin(nextHeading - nibAxis));
      directedWidth *= 0.72 + 0.38 * flexAlignment;
    }

    const tiltFactor = clamp(1 - subAlt / (Math.PI / 2), 0, 1);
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
        const grain = samplePaperGrain(nextTipX + i * 19.3, nextTipY + i * 11.7);
        // Distance-integrated drain/refill (sample-rate invariant).
        const drain = drySignal * (0.004 + Math.abs(t) * 0.009) * stepDist;
        const refill = (1 - drySignal) * 0.015 * stepDist;
        state.filamentLoads[i] = clamp((state.filamentLoads[i] ?? 1) - drain + refill, 0.06, 1);

        const load = state.filamentLoads[i] ?? 1;
        if (grain > load + 0.16) continue;

        const offset = t * spread;
        const strandRadius = Math.max(0.45, (toR / Math.max(2, count * 0.48)) * (0.55 + 0.45 * load));
        filaments.push({
          fromX: state.tipX + perpX * offset,
          fromY: state.tipY + perpY * offset,
          toX: nextTipX + perpX * offset,
          toY: nextTipY + perpY * offset,
          radius: strandRadius,
          // Full pigment coverage inside stroke buffer; paper-tooth breaks streaks naturally.
          alpha: clamp(0.65 + 0.35 * load, 0.35, 1),
        });
      }
    } else if (state.filamentLoads.length > 0) {
      // Wet slow/heavy stroke gently refills filaments over distance traveled.
      const refill = 0.018 * stepDist;
      for (let i = 0; i < state.filamentLoads.length; i += 1) {
        state.filamentLoads[i] = clamp((state.filamentLoads[i] ?? 1) + refill, 0.06, 1);
      }
    }

    // Core coverage inside the stroke scratch buffer (stroke opacity is applied ONCE on composite).
    const coreAlpha =
      kind === 'blue-pencil'
        ? clamp(0.42 + 0.58 * state.smoothedPressure, 0.2, 1)
        : clamp(1 - drySignal * 0.72, 0.18, 1);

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

    if (rawSample.pointerType === 'pen' && params.inkPool > 0.04 && kind !== 'eraser' && state.distanceTravelled < params.size * 0.35) {
      plan.poolDot = {
        x: state.tipX,
        y: state.tipY,
        radius: Math.max(0.6, fromR * (1 + params.inkPool * 0.22)),
        alpha: 1,
      };
    }

    state.prevTipX = state.tipX;
    state.prevTipY = state.tipY;
    state.tipX = nextTipX;
    state.tipY = nextTipY;
    state.prevWidth = directedWidth;
    state.heading = nextHeading;
    state.distanceTravelled += stepDist;

    plans.push(plan);
  }

  state.handleX = sx;
  state.handleY = sy;
  state.prevTimestamp = sts;
  state.prevSample = {
    ...rawSample,
    x: sx,
    y: sy,
    timestamp: sts,
    altitude: salt,
    azimuth: saz,
    twist: stwist,
    pressure: rawSample.pointerType === 'pen' ? clamp(safeFinite(rawSample.pressure, 0.5), 0.015, 1) : state.smoothedPressure,
  };

  return plans;
}

/**
 * Single-plan compatibility wrapper over {@link advanceBrushStroke} for legacy callers/tests.
 */
export function stepBrushPhysics(
  state: BristleStrokeState,
  sample: InputSample,
  params: BrushPhysicsParams,
  kind: BrushPreset['kind'],
): StrokeSegmentRenderPlan | null {
  const plans = advanceBrushStroke(state, sample, params, kind);
  if (plans.length === 0) return null;
  const first = plans[0]!;
  const last = plans[plans.length - 1]!;
  return {
    fromX: first.fromX,
    fromY: first.fromY,
    toX: last.toX,
    toY: last.toY,
    fromRadius: first.fromRadius,
    toRadius: last.toRadius,
    angle: last.angle,
    alpha: last.alpha,
    filaments: plans.flatMap((p) => p.filaments),
    poolDot: first.poolDot,
  };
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
    alpha: 0.95,
    filaments: [],
  };
}
