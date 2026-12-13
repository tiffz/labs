/**
 * Fit one constant-tempo grid to a beat tracker's ticks.
 *
 * A metronome is a straight line through time: `t = phase + k * period`. The line that best
 * matches the music is the least-squares fit through the tracker's own beat ticks, so its slope
 * is the tempo and its intercept is the phase. Both come from hundreds of beats instead of the
 * first few, which is what makes them precise enough to hold for a whole song.
 *
 * Why this exists: tempo was read to the nearest BPM (or snapped to one). On a 281s track at
 * 89.82 BPM, reading 89 drifts the click by 0.8 beats a minute — the tempo "sounds right" and no
 * Beat 1 offset lines up, because no single offset can fit a grid at the wrong tempo.
 *
 * Returns `null` when the ticks do not describe a steady tempo (live rubato, tempo changes, a
 * tracker that lost the beat). Callers then keep their own estimate; a bad fit must not pass as
 * a precise one.
 */

export interface SteadyBeatGridFit {
  bpm: number;
  /** Seconds between beats. */
  period: number;
  /** Time of grid beat `k = 0`; every grid beat is `phase + k * period`. */
  phase: number;
  /** Root-mean-square distance of the inlier ticks from the grid, in seconds. */
  residualRmsSec: number;
  /** Ticks the fit kept. */
  inlierCount: number;
  /** `inlierCount / ticks.length`. */
  inlierFraction: number;
}

/** Ticks farther than this fraction of a beat from the line are dropped before refitting. */
const OUTLIER_FRACTION_OF_PERIOD = 0.12;
/** A steady grid keeps its inliers within this fraction of a beat (RMS). */
const MAX_RESIDUAL_FRACTION_OF_PERIOD = 0.05;
const MIN_INLIERS = 16;
const MIN_INLIER_FRACTION = 0.6;
const REFIT_PASSES = 4;

function leastSquares(xs: readonly number[], ys: readonly number[]): { slope: number; intercept: number } | null {
  const n = xs.length;
  if (n < 2) return null;
  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i += 1) {
    mx += xs[i]!;
    my += ys[i]!;
  }
  mx /= n;
  my /= n;
  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = xs[i]! - mx;
    sxy += dx * (ys[i]! - my);
    sxx += dx * dx;
  }
  if (sxx === 0) return null;
  const slope = sxy / sxx;
  return { slope, intercept: my - slope * mx };
}

/**
 * @param ticks Beat times in seconds, ascending, from one tracker.
 * @param approxBpm The tracker's tempo. Used only to number the ticks (which beat each one is);
 *   the fit then measures the tempo itself.
 */
export function fitSteadyBeatGrid(ticks: readonly number[], approxBpm: number): SteadyBeatGridFit | null {
  if (!(approxBpm > 0) || ticks.length < MIN_INLIERS) return null;
  const approxPeriod = 60 / approxBpm;

  // Number the ticks by walking the gaps, so a dropped beat or a 1% tempo error cannot
  // accumulate into a wrong index the way `round((t - t0) / period)` would over 400 beats.
  const index: number[] = [0];
  for (let i = 1; i < ticks.length; i += 1) {
    const steps = Math.max(1, Math.round((ticks[i]! - ticks[i - 1]!) / approxPeriod));
    index.push(index[i - 1]! + steps);
  }

  let keep = ticks.map((_, i) => i);
  let line: { slope: number; intercept: number } | null = null;
  for (let pass = 0; pass < REFIT_PASSES; pass += 1) {
    line = leastSquares(
      keep.map((i) => index[i]!),
      keep.map((i) => ticks[i]!),
    );
    if (!line || !(line.slope > 0)) return null;
    const { slope, intercept } = line;
    const next = keep.filter(
      (i) => Math.abs(ticks[i]! - (intercept + slope * index[i]!)) <= slope * OUTLIER_FRACTION_OF_PERIOD,
    );
    if (next.length === keep.length) break;
    // Reconsider every tick against the new line, not just the survivors.
    keep = ticks
      .map((_, i) => i)
      .filter((i) => Math.abs(ticks[i]! - (intercept + slope * index[i]!)) <= slope * OUTLIER_FRACTION_OF_PERIOD);
    if (keep.length < MIN_INLIERS) return null;
  }
  if (!line) return null;

  const { slope: period, intercept } = line;
  let sumSq = 0;
  for (const i of keep) {
    const r = ticks[i]! - (intercept + period * index[i]!);
    sumSq += r * r;
  }
  const residualRmsSec = Math.sqrt(sumSq / keep.length);
  const inlierFraction = keep.length / ticks.length;

  if (
    keep.length < MIN_INLIERS ||
    inlierFraction < MIN_INLIER_FRACTION ||
    residualRmsSec > period * MAX_RESIDUAL_FRACTION_OF_PERIOD
  ) {
    return null;
  }

  // Report the phase as the grid beat nearest t = 0 so callers can reason in media time.
  const phase = intercept - Math.floor(intercept / period) * period;
  return {
    bpm: 60 / period,
    period,
    phase,
    residualRmsSec,
    inlierCount: keep.length,
    inlierFraction,
  };
}

/** Grid beat nearest `t` on a fitted grid. */
export function nearestFittedBeat(fit: Pick<SteadyBeatGridFit, 'period' | 'phase'>, t: number): number {
  return fit.phase + Math.round((t - fit.phase) / fit.period) * fit.period;
}
