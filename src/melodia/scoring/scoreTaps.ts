import type { Tune } from '../types';

export interface TapScore {
  /** One per sung note, in order. */
  hits: boolean[];
  right: number;
  total: number;
  /** Taps that match no note. */
  extra: number;
}

/** A tap may be this far from its note: a fifth of a beat, or 0.12 seconds if that is longer. */
const toleranceSec = (beatSec: number): number => Math.max(0.12, beatSec * 0.2);

function match(taps: number[], starts: number[], tolerance: number): { hits: boolean[]; miss: number } {
  const used = new Set<number>();
  let miss = 0;
  const hits = starts.map((start) => {
    let best = -1;
    taps.forEach((tap, i) => {
      if (used.has(i) || Math.abs(tap - start) > tolerance) return;
      if (best < 0 || Math.abs(tap - start) < Math.abs(taps[best]! - start)) best = i;
    });
    if (best < 0) {
      miss += tolerance;
      return false;
    }
    used.add(best);
    miss += Math.abs(taps[best]! - start);
    return true;
  });
  return { hits, miss };
}

/**
 * Matches taps to notes, one tap to one note. Speakers and screens add a delay that is not the
 * player's fault, so it first finds the one shift that suits the whole take.
 */
export function scoreTaps(taps: number[], tune: Tune): TapScore {
  const beatSec = 60 / tune.bpm;
  const starts = tune.notes.filter((n) => n.fromDo !== null).map((n) => n.startBeat * beatSec);
  const tolerance = toleranceSec(beatSec);
  let best = match(taps, starts, tolerance);
  for (let shift = -0.1; shift <= 0.3; shift += 0.02) {
    const tried = match(taps.map((t) => t - shift), starts, tolerance);
    if (tried.miss < best.miss) best = tried;
  }
  const right = best.hits.filter(Boolean).length;
  return { hits: best.hits, right, total: starts.length, extra: taps.length - right };
}
