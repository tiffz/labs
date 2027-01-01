/**
 * Deterministic Brush QA Test Corpus & Perceptual/Metric Evaluators.
 *
 * Generates the canonical 8-stroke Brush Test Sheet at configurable sample rates
 * (60 Hz, 120 Hz, 240 Hz) and computes pixel-level regression metrics:
 *  - Ink coverage ratio & hairline-to-belly bounding thickness ratio
 *  - Anti-beading opacity cap check (detects translucent stamp self-compounding)
 *  - Structural similarity (SSIM) & MAE between 60 Hz and 240 Hz renders
 */
import type { BrushPreset, InputSample, RawInkStroke } from '../types';

export interface BrushQaSheetOptions {
  /** Sample frequency in Hz (60 = desktop mouse, 120 = ProMotion, 240 = Apple Pencil). */
  sampleRateHz?: number;
  /** Canvas width for the test sheet (default 960). */
  width?: number;
  /** Canvas height for the test sheet (default 720). */
  height?: number;
  /** Ink hex color (default #171717). */
  color?: string;
  /** Optional opacity override (e.g. 0.5 for translucency checks). */
  opacityOverride?: number;
}

export interface BrushPixelMetrics {
  width: number;
  height: number;
  nonEmptyPixels: number;
  coverageRatio: number;
  maxAlpha: number;
  meanNonEmptyAlpha: number;
  /** Peak alpha in the 50% crosshatch overlap band (row 5). */
  crosshatchPeakAlpha: number;
  /** Ratio of peak vertical ink span in belly vs hairline zone on row 1 (pressure swell). */
  swellDynamicRatio: number;
}

export interface BrushComparisonMetrics {
  ssim: number;
  mae: number;
  maxChannelDiff: number;
  coverageDelta: number;
}

function makePenSample(
  x: number,
  y: number,
  timestamp: number,
  pressure: number,
  altitude = Math.PI / 2,
  azimuth = 0,
  twist = 0,
): InputSample {
  return {
    x,
    y,
    pressure,
    tiltX: Math.round(((Math.PI / 2 - altitude) * 180) / Math.PI * Math.cos(azimuth)),
    tiltY: Math.round(((Math.PI / 2 - altitude) * 180) / Math.PI * Math.sin(azimuth)),
    altitude,
    azimuth,
    twist,
    timestamp,
    pointerType: 'pen',
  };
}

function sampleCurve(
  durationMs: number,
  sampleRateHz: number,
  startMs: number,
  fn: (u: number, tMs: number) => InputSample,
): InputSample[] {
  const dt = 1000 / Math.max(15, sampleRateHz);
  const steps = Math.max(2, Math.round(durationMs / dt));
  const out: InputSample[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const u = i / steps;
    const tMs = startMs + u * durationMs;
    out.push(fn(u, tMs));
  }
  return out;
}

/**
 * Generates the canonical 8-stroke deterministic Brush QA Test Sheet:
 *  1. Pressure swell (0.04 -> 1.0 -> 0.04 slow pull)
 *  2. High-velocity flick taper (Pentel snap tail)
 *  3. Tight S-curve + sharp 155-deg hairpin turn
 *  4. Fast angled dry-brush sweep (nylon filament split)
 *  5. 50% opacity overlapping cross-hatch (anti-beading regression check)
 *  6. Tilt sweep (altitude 20 deg -> 90 deg)
 *  7. Rapid micro-hatch burst (12 short comic shading strokes)
 *  8. Pointillism dot taps (0-distance stipple preservation)
 */
export function buildBrushQaSheetStrokes(
  preset: BrushPreset,
  opts: BrushQaSheetOptions = {},
): RawInkStroke[] {
  const hz = opts.sampleRateHz ?? 120;
  const color = opts.color ?? '#171717';
  const baseParams = opts.opacityOverride !== undefined
    ? { ...preset.params, opacity: opts.opacityOverride }
    : { ...preset.params };
  const createdAt = '2027-01-01T00:00:00.000Z';
  const strokes: RawInkStroke[] = [];
  let clock = 0;

  const pushStroke = (id: string, samples: InputSample[], paramPatch?: Partial<BrushPreset['params']>): void => {
    strokes.push({
      id,
      brushId: preset.id,
      brushKind: preset.kind,
      color,
      params: { ...baseParams, ...paramPatch },
      samples,
      createdAt,
    });
    clock = (samples[samples.length - 1]?.timestamp ?? clock) + 120;
  };

  // 1. Pressure swell (y = 75, x: 60 -> 880)
  pushStroke(
    'qa-1-pressure-swell',
    sampleCurve(900, hz, clock, (u, t) => {
      const p = 0.04 + 0.96 * Math.sin(u * Math.PI);
      return makePenSample(60 + u * 820, 75, t, p);
    }),
  );

  // 2. High-velocity flick taper (y = 150, accelerating x: 60 -> 880)
  pushStroke(
    'qa-2-velocity-flick',
    sampleCurve(240, hz, clock, (u, t) => {
      const ease = u * u * 0.75 + u * 0.25;
      const p = Math.max(0.03, 0.85 * (1 - u * 0.92));
      return makePenSample(60 + ease * 820, 150 - Math.sin(u * Math.PI) * 14, t, p);
    }),
  );

  // 3. Tight S-curve + sharp hairpin turn (y ~ 240)
  pushStroke(
    'qa-3-scurve-hairpin',
    sampleCurve(720, hz, clock, (u, t) => {
      if (u < 0.65) {
        const s = u / 0.65;
        return makePenSample(
          60 + s * 560,
          240 + Math.sin(s * Math.PI * 3) * 34,
          t,
          0.25 + 0.65 * Math.abs(Math.cos(s * Math.PI * 1.5)),
        );
      }
      // Sharp reversal hairpin back to the left
      const h = (u - 0.65) / 0.35;
      return makePenSample(620 - h * 180, 240 + h * 48, t, 0.35 + 0.4 * (1 - h));
    }),
  );

  // 4. Dry-brush angled speed sweep (y = 345)
  pushStroke(
    'qa-4-dry-brush-sweep',
    sampleCurve(190, hz, clock, (u, t) =>
      makePenSample(60 + u * 820, 345 + Math.sin(u * Math.PI * 2) * 8, t, 0.28 + 0.12 * (1 - u), 0.42, 0.3),
    ),
  );

  // 5. 50% opacity single-stroke slow loop + crosshatch (anti-beading check, y = 440)
  pushStroke(
    'qa-5-opacity-glaze-a',
    sampleCurve(800, hz, clock, (u, t) =>
      makePenSample(70 + u * 360, 440 + Math.sin(u * Math.PI * 2) * 18, t, 0.72),
    ),
    { opacity: 0.5, dryBrush: 0, paperTooth: 0 },
  );
  pushStroke(
    'qa-5-opacity-glaze-b',
    sampleCurve(500, hz, clock, (u, t) =>
      makePenSample(490 + u * 360, 440, t, 0.72),
    ),
    { opacity: 0.5, dryBrush: 0, paperTooth: 0 },
  );

  // 6. Tilt sweep (altitude 0.35 rad -> PI/2, y = 525)
  pushStroke(
    'qa-6-tilt-sweep',
    sampleCurve(600, hz, clock, (u, t) =>
      makePenSample(60 + u * 820, 525, t, 0.55, 0.35 + u * (Math.PI / 2 - 0.35), 0.4),
    ),
  );

  // 7. Micro-hatch burst (12 quick parallel comic hatching strokes, y = 590..645)
  for (let i = 0; i < 12; i += 1) {
    const baseX = 70 + i * 38;
    pushStroke(
      `qa-7-hatch-${i}`,
      sampleCurve(75, hz, clock, (u, t) =>
        makePenSample(baseX + u * 26, 645 - u * 52, t, Math.max(0.08, 0.65 * Math.sin(u * Math.PI))),
      ),
    );
  }

  // 8. Pointillism dot taps (0-distance taps, y = 620, x = 580..860)
  for (let i = 0; i < 6; i += 1) {
    const dx = 590 + i * 50;
    const p = 0.18 + i * 0.15;
    pushStroke(`qa-8-dot-${i}`, [makePenSample(dx, 620, clock, p)]);
  }

  return strokes;
}

/** Measures bounding stroke width at a given x-column band within an RGBA buffer. */
function measureBandThickness(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
): number {
  let maxSpan = 0;
  const cx0 = Math.max(0, Math.floor(x0));
  const cx1 = Math.min(width - 1, Math.ceil(x1));
  const cy0 = Math.max(0, Math.floor(y0));
  const cy1 = Math.min(height - 1, Math.ceil(y1));
  for (let x = cx0; x <= cx1; x += 1) {
    let top = -1;
    let bottom = -1;
    for (let y = cy0; y <= cy1; y += 1) {
      const a = rgba[(y * width + x) * 4 + 3] ?? 0;
      if (a > 24) {
        if (top < 0) top = y;
        bottom = y;
      }
    }
    if (top >= 0) maxSpan = Math.max(maxSpan, bottom - top + 1);
  }
  return maxSpan;
}

/** Computes quantitative quality and anti-beading invariants from a rendered RGBA QA sheet. */
export function computeBrushPixelMetrics(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): BrushPixelMetrics {
  const total = width * height;
  let nonEmpty = 0;
  let maxAlpha = 0;
  let alphaSum = 0;
  for (let i = 0; i < total; i += 1) {
    const a = rgba[i * 4 + 3] ?? 0;
    if (a > 0) {
      nonEmpty += 1;
      alphaSum += a;
      if (a > maxAlpha) maxAlpha = a;
    }
  }

  // Row 5 (y: 410..470, x: 490..850) holds the single-pass 50% opacity glaze line.
  let crosshatchPeakAlpha = 0;
  const gy0 = Math.max(0, Math.min(height - 1, 415));
  const gy1 = Math.max(0, Math.min(height - 1, 465));
  const gx0 = Math.max(0, Math.min(width - 1, 500));
  const gx1 = Math.max(0, Math.min(width - 1, 840));
  for (let y = gy0; y <= gy1; y += 1) {
    for (let x = gx0; x <= gx1; x += 1) {
      const a = rgba[(y * width + x) * 4 + 3] ?? 0;
      if (a > crosshatchPeakAlpha) crosshatchPeakAlpha = a;
    }
  }

  // Row 1 (y: 35..115) holds the pressure swell (hairline near x=70..100, belly near x=440..500).
  const hairlineSpan = measureBandThickness(rgba, width, height, 68, 95, 35, 115);
  const bellySpan = measureBandThickness(rgba, width, height, 430, 510, 35, 115);
  const swellDynamicRatio = hairlineSpan > 0 ? bellySpan / hairlineSpan : 0;

  return {
    width,
    height,
    nonEmptyPixels: nonEmpty,
    coverageRatio: total > 0 ? nonEmpty / total : 0,
    maxAlpha,
    meanNonEmptyAlpha: nonEmpty > 0 ? alphaSum / nonEmpty : 0,
    crosshatchPeakAlpha,
    swellDynamicRatio,
  };
}

/**
 * Computes global Structural Similarity (SSIM) + MAE over alpha coverage between two
 * rendered RGBA buffers (e.g. 60 Hz vs 240 Hz sample-rate invariance check).
 */
export function compareBrushRenders(
  a: Uint8ClampedArray,
  b: Uint8ClampedArray,
  width: number,
  height: number,
): BrushComparisonMetrics {
  const n = Math.min(width * height, Math.floor(a.length / 4), Math.floor(b.length / 4));
  if (n === 0) return { ssim: 1, mae: 0, maxChannelDiff: 0, coverageDelta: 0 };

  let sumA = 0;
  let sumB = 0;
  let absDiffSum = 0;
  let maxDiff = 0;
  let covA = 0;
  let covB = 0;

  for (let i = 0; i < n; i += 1) {
    const va = a[i * 4 + 3] ?? 0;
    const vb = b[i * 4 + 3] ?? 0;
    sumA += va;
    sumB += vb;
    if (va > 10) covA += 1;
    if (vb > 10) covB += 1;
    const d = Math.abs(va - vb);
    absDiffSum += d;
    if (d > maxDiff) maxDiff = d;
  }

  const meanA = sumA / n;
  const meanB = sumB / n;
  let varA = 0;
  let varB = 0;
  let covAB = 0;
  for (let i = 0; i < n; i += 1) {
    const da = (a[i * 4 + 3] ?? 0) - meanA;
    const db = (b[i * 4 + 3] ?? 0) - meanB;
    varA += da * da;
    varB += db * db;
    covAB += da * db;
  }
  varA /= n;
  varB /= n;
  covAB /= n;

  const c1 = (0.01 * 255) ** 2;
  const c2 = (0.03 * 255) ** 2;
  const ssim =
    ((2 * meanA * meanB + c1) * (2 * covAB + c2)) /
    ((meanA * meanA + meanB * meanB + c1) * (varA + varB + c2));

  return {
    ssim,
    mae: absDiffSum / (n * 255),
    maxChannelDiff: maxDiff,
    coverageDelta: Math.abs(covA - covB) / n,
  };
}
