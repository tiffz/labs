import { median } from './scoring/scoreTake';
import type { VoiceRange } from './types';

const MIN_SAMPLES = 20;
/** A comfortable note sits low in the voice: about this far above the bottom of the easy octave. */
const BELOW_COMFORTABLE = 4;

/** An easy octave around one comfortable note. `null` when the note was not steady enough to trust. */
export function rangeFromNote(pitches: number[]): VoiceRange | null {
  if (pitches.length < MIN_SAMPLES) return null;
  const middle = median(pitches);
  const steady = pitches.filter((p) => Math.abs(p - middle) < 1).length;
  if (steady < pitches.length * 0.6) return null;
  const low = Math.round(middle) - BELOW_COMFORTABLE;
  return { low, high: low + 12 };
}
