import type { TimeSignature } from '../shared/rhythm/types';
import type { SubdivisionLevel } from './engine/types';
import { getDefaultSubdivisionLevel, getSubdivisionOptions } from './engine/types';

/** `level` if this time signature offers it, otherwise the time signature's default. */
export function subdivisionLevelFor(
  ts: TimeSignature,
  level: SubdivisionLevel | undefined,
): SubdivisionLevel {
  const offered = getSubdivisionOptions(ts).some((o) => o.level === level);
  return offered && level !== undefined ? level : getDefaultSubdivisionLevel(ts);
}
