/**
 * Shared chord theory helpers used by multiple music apps.
 */

import type { Chord, ChordQuality, Key, RomanNumeral } from './chordTypes';
import { parseSongKey } from './songKeyFormat';
import { pitchClassForNote, spellScaleDegree } from './theory/pitchClass';

export type HarmonicMode = 'major' | 'minor';

const ROMAN_TO_DEGREE: Record<RomanNumeral, number> = {
  I: 0,
  II: 1,
  III: 2,
  IV: 3,
  V: 4,
  VI: 5,
  VII: 6,
  i: 0,
  ii: 1,
  iii: 2,
  iv: 3,
  v: 4,
  vi: 5,
  vii: 6,
  'vii°': 6,
};

const MAJOR_SCALE_INTERVALS = [0, 2, 4, 5, 7, 9, 11] as const;
const MINOR_SCALE_INTERVALS = [0, 2, 3, 5, 7, 8, 10] as const;

export function harmonicModeFromSongKey(songKey: string): HarmonicMode {
  return parseSongKey(songKey).mode;
}

export function songKeyToTonic(songKey: string): Key {
  return parseSongKey(songKey).root as Key;
}

/** Resolve roman numerals in a full song key string (root + major/minor). */
export function progressionToChordsInSongKey(
  progression: RomanNumeral[],
  songKey: string,
): Chord[] {
  const { root, mode } = parseSongKey(songKey);
  return progressionToChords(progression, root as Key, mode);
}

export function getScalePitchClasses(key: Key, mode: HarmonicMode = 'major'): number[] {
  const tonicPc = keyToChromaticIndex(key);
  const scaleIntervals = mode === 'major' ? MAJOR_SCALE_INTERVALS : MINOR_SCALE_INTERVALS;
  return scaleIntervals.map((interval) => (tonicPc + interval) % 12);
}

function getChordQuality(roman: RomanNumeral): ChordQuality {
  if (roman === 'vii°') return 'diminished';
  return roman === roman.toUpperCase() ? 'major' : 'minor';
}

/** Keys with more than six sharps or flats, under the name people write them in. */
const EVERYDAY_TONIC: Record<HarmonicMode, Partial<Record<Key, Key>>> = {
  major: { 'C#': 'Db', 'D#': 'Eb', 'G#': 'Ab', 'A#': 'Bb' },
  minor: { Db: 'C#', Gb: 'F#', Ab: 'G#', 'A#': 'Bb' },
};

function keyToChromaticIndex(key: Key): number {
  return pitchClassForNote(key) ?? 0;
}

export function romanNumeralToChord(
  roman: RomanNumeral,
  key: Key,
  mode: HarmonicMode = 'major'
): Chord {
  const degree = ROMAN_TO_DEGREE[roman];
  const quality = getChordQuality(roman);
  const keyIndex = keyToChromaticIndex(key);
  const scaleIntervals =
    mode === 'major' ? MAJOR_SCALE_INTERVALS : MINOR_SCALE_INTERVALS;
  const rootChromaticIndex = (keyIndex + scaleIntervals[degree]) % 12;
  const rootNote = spellScaleDegree(EVERYDAY_TONIC[mode][key] ?? key, degree, rootChromaticIndex);

  return {
    root: rootNote,
    quality,
    inversion: 0,
    octave: 4,
  };
}

export function progressionToChords(
  progression: RomanNumeral[],
  key: Key,
  mode: HarmonicMode = 'major'
): Chord[] {
  return progression.map((roman) => romanNumeralToChord(roman, key, mode));
}
