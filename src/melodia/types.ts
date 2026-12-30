import type { Key } from '../shared/music/scoreTypes';

/** One note or rest. Pitch is semitones above Do, so a tune carries no key of its own. */
export interface TuneNote {
  /** Semitones above Do. `null` is a rest. */
  fromDo: number | null;
  /** Start and length, in beats from the first note. */
  startBeat: number;
  beats: number;
}

export interface Tune {
  id: string;
  beatsPerBar: number;
  bpm: number;
  notes: TuneNote[];
  totalBeats: number;
}

export interface Lesson {
  id: string;
  title: string;
  /** One sentence on what is new. */
  goal: string;
  tunes: Tune[];
}

/** The lowest and highest notes that are easy to sing, as MIDI numbers. */
export interface VoiceRange {
  low: number;
  high: number;
}

/** Where a tune sits for one voice. */
export interface Placement {
  key: Key;
  /** Do as sung and played. */
  doMidi: number;
  /** Do as drawn. A low voice reads an octave above where it sings, so the notes stay on the staff. */
  writtenDoMidi: number;
}

export interface PitchSample {
  /** Seconds from the first beat, on the audio clock. */
  t: number;
  /** Sung pitch as a fractional MIDI number. `null` is silence. */
  midi: number | null;
}
