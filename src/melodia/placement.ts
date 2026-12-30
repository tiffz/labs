import type { Key } from '../shared/music/scoreTypes';
import type { Placement, Tune, VoiceRange } from './types';

/** Keys with 3 sharps or flats at most. A key signature should not be the hard part. */
const EASY_KEYS: { key: Key; pitchClass: number; marks: number }[] = [
  { key: 'C', pitchClass: 0, marks: 0 },
  { key: 'G', pitchClass: 7, marks: 1 },
  { key: 'F', pitchClass: 5, marks: 1 },
  { key: 'D', pitchClass: 2, marks: 2 },
  { key: 'Bb', pitchClass: 10, marks: 2 },
  { key: 'A', pitchClass: 9, marks: 3 },
  { key: 'Eb', pitchClass: 3, marks: 3 },
];

/** The lowest note a tune may be drawn with: middle C, one ledger line down. */
const LOWEST_WRITTEN = 60;

/** Keys this close to the best one, in semitones from the middle of the voice, feel the same to sing. */
const AS_GOOD = 2.5;

/**
 * Picks an easy key that puts the tune inside the voice, near its middle. `turn` steps through the
 * keys that fit about as well, so a lesson moves around the staff and nobody learns "do is that line".
 * If the tune is wider than the voice, it picks the key that overshoots least.
 */
export function placeTune(tune: Tune, range: VoiceRange, turn = 0): Placement {
  const pitches = tune.notes.flatMap((note) => (note.fromDo === null ? [] : [note.fromDo]));
  const min = Math.min(...pitches);
  const max = Math.max(...pitches);
  const middle = (range.low + range.high) / 2;
  const choices: { key: Key; doMidi: number; cost: number }[] = [];
  for (const { key, pitchClass, marks } of EASY_KEYS) {
    for (let doMidi = pitchClass + 24; doMidi <= 96; doMidi += 12) {
      const overshoot = Math.max(0, range.low - (doMidi + min)) + Math.max(0, doMidi + max - range.high);
      const cost = overshoot * 100 + Math.abs(doMidi + (min + max) / 2 - middle) + marks * 0.5;
      choices.push({ key, doMidi, cost });
    }
  }
  choices.sort((a, b) => a.cost - b.cost);
  const good = choices.filter((c) => c.cost <= choices[0]!.cost + AS_GOOD);
  const { key, doMidi } = good[turn % good.length]!;
  let writtenDoMidi = doMidi;
  while (writtenDoMidi + min < LOWEST_WRITTEN) writtenDoMidi += 12;
  while (writtenDoMidi + min >= LOWEST_WRITTEN + 12) writtenDoMidi -= 12;
  return { key, doMidi, writtenDoMidi };
}

const SYLLABLE_NAMES: Record<number, string> = { 0: 'do', 2: 're', 4: 'mi', 5: 'fa', 7: 'sol', 9: 'la', 11: 'ti' };

/** The syllable for a note of the major scale. A note outside it has none, and lessons use none. */
export function syllable(fromDo: number): string | null {
  return SYLLABLE_NAMES[((fromDo % 12) + 12) % 12] ?? null;
}
