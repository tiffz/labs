import type { Key } from '../chordTypes';

export const FLAT_KEYS = new Set<Key>(['C', 'F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb']);

export const FLAT_CHROMATIC = [
  'C',
  'Db',
  'D',
  'Eb',
  'E',
  'F',
  'Gb',
  'G',
  'Ab',
  'A',
  'Bb',
  'B',
] as const;

export const SHARP_CHROMATIC = [
  'C',
  'C#',
  'D',
  'D#',
  'E',
  'F',
  'F#',
  'G',
  'G#',
  'A',
  'A#',
  'B',
] as const;

const LETTERS = 'CDEFGAB';
const NATURAL_PITCH_CLASSES = [0, 2, 4, 5, 7, 9, 11] as const;

export function usesFlatSpelling(key: Key): boolean {
  return FLAT_KEYS.has(key);
}

export function chromaticForKey(key: Key): readonly string[] {
  return usesFlatSpelling(key) ? FLAT_CHROMATIC : SHARP_CHROMATIC;
}

export function normalizePitchClass(value: number): number {
  return ((value % 12) + 12) % 12;
}

export function spellPitchClass(pitchClass: number, key: Key): string {
  const chromatic = chromaticForKey(key);
  return chromatic[normalizePitchClass(pitchClass)] ?? 'C';
}

/** Pitch class of any note name, double accidentals included (`Cb` is 11), or null for a bad name. */
export function pitchClassForNote(note: string): number | null {
  const natural = NATURAL_PITCH_CLASSES[/^[A-G](?:#*|b*)$/.test(note) ? LETTERS.indexOf(note[0]!) : -1];
  if (natural === undefined) return null;
  const accidentals = note.length - 1;
  return normalizePitchClass(natural + (note.endsWith('b') ? -accidentals : accidentals));
}

/**
 * Name a scale degree (0 is the tonic). A scale uses each letter once, so the degree fixes the
 * letter and the pitch fixes its sharps or flats: the sixth of D minor is Bb, never A#.
 */
export function spellScaleDegree(tonic: Key, degree: number, pitchClass: number): string {
  const letter = (LETTERS.indexOf(tonic[0]!) + degree) % 7;
  const shift = normalizePitchClass(pitchClass - NATURAL_PITCH_CLASSES[letter]! + 6) - 6;
  return LETTERS[letter]! + (shift < 0 ? 'b' : '#').repeat(Math.abs(shift));
}

/** Respell a common root for the key. Rarer names (`Cb`, `E#`) are a choice, so they stay. */
export function spellRootForKey(root: string, key: Key): string {
  const pc = pitchClassForNote(root);
  const isCommon = [...FLAT_CHROMATIC, ...SHARP_CHROMATIC].some((name) => name === root);
  if (pc === null || !isCommon) return root;
  return spellPitchClass(pc, key);
}
