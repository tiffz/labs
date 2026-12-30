import type { PitchSample, Placement, Tune } from './types';

export interface TracePoint {
  beat: number;
  /** Semitones above do, as sung. `null` is silence. */
  fromDo: number | null;
}

/** Turns a take into points for the staff, in the singer's own octave and with the delay taken off. */
export function traceFor(
  samples: PitchSample[],
  tune: Tune,
  placement: Placement,
  lagSec: number
): TracePoint[] {
  const pitches = samples.flatMap((s) => (s.midi === null ? [] : [s.midi - placement.doMidi]));
  const sorted = [...pitches].sort((a, b) => a - b);
  const written = tune.notes.flatMap((n) => (n.fromDo === null ? [] : [n.fromDo])).sort((a, b) => a - b);
  const octave =
    sorted.length > 0
      ? 12 * Math.round((sorted[sorted.length >> 1]! - written[written.length >> 1]!) / 12)
      : 0;
  return samples.map((s) => ({
    beat: ((s.t - lagSec) * tune.bpm) / 60,
    fromDo: s.midi === null ? null : s.midi - placement.doMidi - octave,
  }));
}
