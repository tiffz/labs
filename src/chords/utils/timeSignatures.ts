import type {
  ChordProgressionState,
  LockedOptions,
  TimeSignature,
} from '../types';
import { CHORD_STYLING_STRATEGIES } from '../data/chordStylingStrategies';
import { getCompatibleStylingStrategies } from './stylingCompatibility';

type MeterChange = Pick<
  ChordProgressionState,
  'timeSignature' | 'stylingStrategy'
>;

export function isSameTimeSignature(a: TimeSignature, b: TimeSignature): boolean {
  return a.numerator === b.numerator && a.denominator === b.denominator;
}

/** Every time signature that at least one styling fits. */
export const AVAILABLE_TIME_SIGNATURES: ReadonlyArray<TimeSignature> = Object.values(
  CHORD_STYLING_STRATEGIES
)
  .flatMap((config) => config.compatibleTimeSignatures)
  .filter(
    (ts, index, all) => all.findIndex((other) => isSameTimeSignature(other, ts)) === index
  )
  .map(({ numerator, denominator }) => ({ numerator, denominator }))
  .sort((a, b) => a.denominator - b.denominator || a.numerator - b.numerator);

/** Not every styling fits every meter. Keep the one in use if it does, or the lock on it is broken. */
export function timeSignatureChange(
  state: Pick<ChordProgressionState, 'stylingStrategy'>,
  timeSignature: TimeSignature
): MeterChange {
  const fitting = getCompatibleStylingStrategies(timeSignature);
  const stylingStrategy = fitting.includes(state.stylingStrategy)
    ? state.stylingStrategy
    : (fitting[0] ?? state.stylingStrategy);
  return { timeSignature, stylingStrategy };
}

/** A random time signature. With the styling locked, only one that it fits. */
export function timeSignatureRandomChange(
  state: Pick<ChordProgressionState, 'stylingStrategy'>,
  lockedOptions: Pick<LockedOptions, 'stylingStrategy'>
): MeterChange {
  const options = lockedOptions.stylingStrategy
    ? AVAILABLE_TIME_SIGNATURES.filter((ts) =>
        getCompatibleStylingStrategies(ts).includes(state.stylingStrategy)
      )
    : AVAILABLE_TIME_SIGNATURES;
  return timeSignatureChange(
    state,
    options[Math.floor(Math.random() * options.length)]
  );
}
