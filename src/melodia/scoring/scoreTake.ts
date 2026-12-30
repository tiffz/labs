import type { PitchSample, Placement, Tune } from '../types';

/** `unheard` means no steady pitch reached the mic. It is not a wrong note. */
export type NoteVerdict = 'right' | 'low' | 'high' | 'unheard';

export interface NoteResult {
  /** Index into `tune.notes`. */
  noteIndex: number;
  verdict: NoteVerdict;
  /** Semitones above (+) or below (-) the written note, in the singer's own octave. */
  offBy: number | null;
  /** Seconds after (+) or before (-) the singer's usual delay. `null` when the start cannot be heard. */
  lateBy: number | null;
  timing: 'on' | 'early' | 'late' | null;
}

export interface TakeScore {
  notes: NoteResult[];
  right: number;
  total: number;
  /** Set when the tune's shape was right but it all sat this many semitones away. */
  shiftedBy: number | null;
  /** The delay between the click and the voice reaching us: the device's and the singer's together. */
  lagSec: number;
}

/** Half a semitone. Past it, the nearest piano key is a different note. */
const PITCH_TOLERANCE = 0.5;
const MAX_LAG_SEC = 0.45;
const LAG_STEP_SEC = 0.02;
/** Speakers, mic and pitch tracker together, on a usual laptop. It only settles ties. */
const USUAL_LAG_SEC = 0.15;
/** How much of a note must carry a pitch for us to judge it. */
const MIN_VOICED = 0.3;
const TIMING_TOLERANCE_BEATS = 0.22;

interface Target {
  noteIndex: number;
  midi: number;
  start: number;
  end: number;
}

export function median(values: number[]): number {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function targetsFor(tune: Tune, placement: Placement): Target[] {
  const beatSec = 60 / tune.bpm;
  return tune.notes.flatMap((note, noteIndex) =>
    note.fromDo === null
      ? []
      : [
          {
            noteIndex,
            midi: placement.doMidi + note.fromDo,
            start: note.startBeat * beatSec,
            end: (note.startBeat + note.beats) * beatSec,
          },
        ]
  );
}

type Voiced = { t: number; midi: number };

/** Sung minus written, for every voiced sample that falls on a note once `lag` is taken off. */
function errorsAt(voiced: Voiced[], targets: Target[], lag: number): number[] {
  const errors: number[] = [];
  for (const sample of voiced) {
    const t = sample.t - lag;
    const target = targets.find((note) => t >= note.start && t < note.end);
    if (target) errors.push(sample.midi - target.midi);
  }
  return errors;
}

/**
 * Finds the delay at which the voice best follows the tune's shape. It compares shapes, not pitches,
 * so a take sung in another octave, or a little flat, still lines up.
 */
function findLag(voiced: Voiced[], targets: Target[]): number {
  let best = { lag: USUAL_LAG_SEC, cost: Infinity };
  for (let step = 0; step * LAG_STEP_SEC <= MAX_LAG_SEC; step += 1) {
    const lag = step * LAG_STEP_SEC;
    const errors = errorsAt(voiced, targets, lag);
    if (errors.length === 0) continue;
    const middle = median(errors);
    const misfit = errors.reduce((sum, e) => sum + Math.min(2, Math.abs(e - middle)), 0) / errors.length;
    const cost = misfit + Math.abs(lag - USUAL_LAG_SEC) * 0.05;
    if (cost < best.cost) best = { lag, cost };
  }
  return best.lag;
}

/** Judges each written note by what was sung while it lasted, and never by any other note. */
export function scoreTake(samples: PitchSample[], tune: Tune, placement: Placement): TakeScore {
  const targets = targetsFor(tune, placement);
  const beatSec = 60 / tune.bpm;
  const voiced = samples.filter((s): s is Voiced => s.midi !== null);
  const lagSec = findLag(voiced, targets);
  const overall = median(errorsAt(voiced, targets, lagSec));
  const octave = Number.isNaN(overall) ? 0 : 12 * Math.round(overall / 12);

  const results = targets.map((target): NoteResult => {
    const length = target.end - target.start;
    // Skip the slide into the note, and the breath or slide out of it.
    const from = target.start + lagSec + Math.min(0.15, length * 0.25);
    const to = target.end + lagSec - Math.min(0.08, length * 0.15);
    const heard = samples.filter((s) => s.t >= from && s.t < to);
    const pitches = heard.flatMap((s) => (s.midi === null ? [] : [s.midi]));
    if (pitches.length === 0 || pitches.length < heard.length * MIN_VOICED) {
      return { noteIndex: target.noteIndex, verdict: 'unheard', offBy: null, lateBy: null, timing: null };
    }
    const offBy = median(pitches) - target.midi - octave;
    const verdict = Math.abs(offBy) <= PITCH_TOLERANCE ? 'right' : offBy < 0 ? 'low' : 'high';
    return { noteIndex: target.noteIndex, verdict, offBy, lateBy: null, timing: null };
  });

  // A note's start is only audible when the pitch changes or the voice was silent before it.
  results.forEach((result, i) => {
    if (result.offBy === null) return;
    const target = targets[i]!;
    const sung = target.midi + octave + result.offBy;
    const previous = results[i - 1];
    const previousSung =
      previous && previous.offBy !== null ? targets[i - 1]!.midi + octave + previous.offBy : null;
    if (previousSung !== null && Math.abs(previousSung - sung) < 1) return;
    const earliest = target.start + lagSec - 0.4 * beatSec;
    const first = voiced.find((s) => s.t >= earliest && s.t < target.end + lagSec && Math.abs(s.midi - sung) < 0.7);
    if (first) result.lateBy = first.t - lagSec - target.start;
  });
  const usualDelay = median(results.flatMap((r) => (r.lateBy === null ? [] : [r.lateBy])));
  for (const result of results) {
    if (result.lateBy === null) continue;
    result.lateBy -= usualDelay;
    const beats = result.lateBy / beatSec;
    result.timing = Math.abs(beats) <= TIMING_TOLERANCE_BEATS ? 'on' : beats < 0 ? 'early' : 'late';
  }

  return {
    notes: results,
    right: results.filter((r) => r.verdict === 'right').length,
    total: results.length,
    shiftedBy: findShift(results, targets),
    lagSec,
  };
}

function findShift(results: NoteResult[], targets: Target[]): number | null {
  // One pitch has no shape, so it cannot be "the right shape in the wrong place".
  if (new Set(targets.map((t) => t.midi)).size < 2) return null;
  const errors = results.map((r) => r.offBy);
  if (errors.some((e) => e === null)) return null;
  const middle = median(errors as number[]);
  if (Math.abs(middle) <= PITCH_TOLERANCE) return null;
  return (errors as number[]).every((e) => Math.abs(e - middle) <= PITCH_TOLERANCE) ? middle : null;
}
