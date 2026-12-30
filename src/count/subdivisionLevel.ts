import type { TimeSignature } from '../shared/rhythm/types';
import type { SubdivisionLevel, SubdivisionVolumes } from './engine/types';
import { getDefaultSubdivisionLevel, getSubdivisionOptions } from './engine/types';

export const DEFAULT_EIGHTH_VOL = 0.5;
export const DEFAULT_SIXTEENTH_VOL = 0.3;

/** `level` if this time signature offers it, otherwise the time signature's default. */
export function subdivisionLevelFor(
  ts: TimeSignature,
  level: SubdivisionLevel | undefined,
): SubdivisionLevel {
  const offered = getSubdivisionOptions(ts).some((o) => o.level === level);
  return offered && level !== undefined ? level : getDefaultSubdivisionLevel(ts);
}

/**
 * Map a subdivision level across a time-signature change by musical meaning
 * rather than raw slot number.
 *
 * In `/4`, level 1 is pulse-only (`♩`) and level 2 is duple (`÷2`); in `/8`,
 * level 2 is pulse-only (`♪`) and level 4 is duple (`÷2`). Keeping the raw
 * number turns "÷2" into no-subdivision (and vice versa).
 */
export function translateSubdivisionLevel(
  fromTs: TimeSignature,
  toTs: TimeSignature,
  level: SubdivisionLevel,
): SubdivisionLevel {
  const fromEighth = fromTs.denominator === 8;
  const toEighth = toTs.denominator === 8;
  if (fromEighth === toEighth) {
    return subdivisionLevelFor(toTs, level);
  }
  if (toEighth) {
    if (level === 2 || level === 4) return 4;
    return getDefaultSubdivisionLevel(toTs);
  }
  if (level === 2) return 1;
  if (level === 4) return 2;
  return subdivisionLevelFor(toTs, level);
}

/** Raise silent eighth/sixteenth channels to audible defaults when a subdivision level uses them. */
export function ensureAudibleSubdivisionVolumes(
  volumes: SubdivisionVolumes,
  level: SubdivisionLevel,
): SubdivisionVolumes {
  const needsEighth = (typeof level === 'number' && level >= 2) || level === 'swing8';
  const needsSixteenth = level === 4;
  const raiseEighth = needsEighth && volumes.eighth === 0;
  const raiseSixteenth = needsSixteenth && volumes.sixteenth === 0;
  if (!raiseEighth && !raiseSixteenth) return volumes;
  return {
    ...volumes,
    ...(raiseEighth ? { eighth: DEFAULT_EIGHTH_VOL } : {}),
    ...(raiseSixteenth ? { sixteenth: DEFAULT_SIXTEENTH_VOL } : {}),
  };
}
