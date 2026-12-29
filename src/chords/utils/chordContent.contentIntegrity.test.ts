import { describe, expect, it } from 'vitest';
import { DISPLAY_KEYS_12 } from '../../shared/music/musicInputConstants';
import { progressionToChordsInSongKey } from '../../shared/music/chordTheory';
import { generateVoicing } from '../../shared/music/chordVoicing';
import { COMMON_CHORD_PROGRESSIONS } from '../data/chordProgressions';
import type { ChordQuality, RomanNumeral } from '../types';

/**
 * Every chord Chords can name, checked against spelling rules worked out here rather than against
 * the app's own tables.
 *
 * - A scale uses each letter once, in order; its step pattern fixes the sharps and flats.
 * - A capital roman numeral is a major triad and a small one is minor
 *   (Open Music Theory, https://viva.pressbooks.pub/openmusictheory/chapter/roman-numerals/).
 * - A chord is a stack of thirds (or a 2nd / 4th for sus chords), counted in semitones.
 */
const LETTERS = 'CDEFGAB';
const NATURAL = [0, 2, 4, 5, 7, 9, 11];
const STEPS = { major: [2, 2, 1, 2, 2, 2, 1], minor: [2, 1, 2, 2, 1, 2, 2] } as const;
type Mode = keyof typeof STEPS;
const MODES: Mode[] = ['major', 'minor'];

const mod12 = (n: number) => ((n % 12) + 12) % 12;

function pitchClass(note: string): number {
  const shift = [...note.slice(1)].reduce((sum, mark) => sum + (mark === '#' ? 1 : -1), 0);
  return mod12(NATURAL[LETTERS.indexOf(note[0]!)]! + shift);
}

function spellScale(tonic: string, mode: Mode): string[] {
  let target = pitchClass(tonic);
  return STEPS[mode].map((step, i) => {
    const letter = (LETTERS.indexOf(tonic[0]!) + i) % 7;
    const shift = mod12(target - NATURAL[letter]! + 6) - 6;
    target += step;
    return LETTERS[letter]! + (shift < 0 ? 'b' : '#').repeat(Math.abs(shift));
  });
}

const DEGREES = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

/**
 * Chords the app gets wrong today, listed so a new mistake still fails and a fix has to delete its
 * line. The code is shared by several apps, so the fix is a decision for its owner.
 *
 * 1. "VII" gives a diminished triad in every key; the capital means major.
 * 2. Some roots take a sharp (or the wrong letter) where the key needs a flat. They sound right
 *    and read wrong.
 */
const KNOWN_WRONG_SPELLING: Record<string, string> = {
  'F# major VII': 'F', // E#
  'F# major vii': 'F', // E#
  'Db minor III': 'E', // Fb
  'Db minor iii': 'E', // Fb
  'Db minor VI': 'A', // Bbb
  'Db minor vi': 'A', // Bbb
  'Db minor VII': 'B', // Cb
  'Db minor vii': 'B', // Cb
  'D minor VI': 'A#', // Bb
  'D minor vi': 'A#', // Bb
  'Eb minor VI': 'B', // Cb
  'Eb minor vi': 'B', // Cb
  'G minor III': 'A#', // Bb
  'G minor iii': 'A#', // Bb
  'G minor VI': 'D#', // Eb
  'G minor vi': 'D#', // Eb
  'Ab minor III': 'B', // Cb
  'Ab minor iii': 'B', // Cb
  'Ab minor VI': 'E', // Fb
  'Ab minor vi': 'E', // Fb
};

const chordName = (root: string, quality: string) => `${root} ${quality}`;

describe('roman numerals name the right chord', () => {
  const cases = MODES.flatMap((mode) =>
    DISPLAY_KEYS_12.flatMap((key) =>
      DEGREES.flatMap((degree, i) =>
        [degree, degree.toLowerCase()].map((roman) => ({
          id: `${key} ${mode} ${roman}`,
          roman: roman as RomanNumeral,
          song: `${key} ${mode}`,
          root: spellScale(key, mode)[i]!,
          quality: roman === degree ? 'major' : 'minor',
        })),
      ),
    ),
  );

  it('covers 14 numerals in 12 keys and 2 modes', () => {
    expect(cases).toHaveLength(336);
  });

  it('matches the scale spelling and the case of the numeral', () => {
    const wrong = cases.flatMap(({ id, roman, song, root, quality }) => {
      const [chord] = progressionToChordsInSongKey([roman], song);
      const got = chordName(chord!.root, chord!.quality);
      const knownRoot = KNOWN_WRONG_SPELLING[id] ?? root;
      const knownQuality = roman === 'VII' ? 'diminished' : quality;
      return got === chordName(knownRoot, knownQuality) ? [] : [`${id}: ${got}, want ${root} ${quality}`];
    });
    expect(wrong).toEqual([]);
  });

  it('lists only spellings that really are wrong', () => {
    const right = cases.filter(({ id, root }) => KNOWN_WRONG_SPELLING[id] === root).map((c) => c.id);
    expect(right).toEqual([]);
    expect(Object.keys(KNOWN_WRONG_SPELLING).filter((id) => !cases.some((c) => c.id === id))).toEqual([]);
  });
});

/**
 * Patterns with a published name, and where. The other presets are only held to their own name.
 * "Axis" pattern and its rotation: https://en.wikipedia.org/wiki/I%E2%80%93V%E2%80%93vi%E2%80%93IV_progression
 * 50s: https://en.wikipedia.org/wiki/%2750s_progression
 * Jazz: https://viva.pressbooks.pub/openmusictheory/chapter/ii-v-i/
 * Canon (D A Bm F#m G D G A): https://en.wikipedia.org/wiki/Pachelbel%27s_Canon
 */
const PUBLISHED: Record<string, string> = {
  'Popular pop cadence': 'I V vi IV',
  'Modern pop and rock': 'vi IV I V',
  'Classic 50s progression': 'I vi IV V',
  'Jazz turnaround': 'ii V I',
  'Common jazz standard movement': 'I vi ii V',
  "Pachelbel's canon pattern": 'I V vi iii IV I IV V',
};

describe('preset progressions play what their name says', () => {
  it('matches the published pattern', () => {
    const taught = COMMON_CHORD_PROGRESSIONS.map((p) => [p.description, p.progression.join(' ')]);
    expect(Object.fromEntries(taught)).toMatchObject(PUBLISHED);
  });

  it.each(COMMON_CHORD_PROGRESSIONS.map((p) => [p.name, p.progression.join('–')]))('%s', (name, played) => {
    expect(played).toBe(name);
  });
});

/** Semitones above the root. */
const CHORD_TONES: Record<ChordQuality, number[]> = {
  major: [0, 4, 7],
  minor: [0, 3, 7],
  diminished: [0, 3, 6],
  augmented: [0, 4, 8],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  dominant7: [0, 4, 7, 10],
  major7: [0, 4, 7, 11],
  minor7: [0, 3, 7, 10],
};
const ROOTS = 'C C# Db D D# Eb E F F# Gb G G# Ab A A# Bb B'.split(' ');

describe('chords sound the right notes', () => {
  it.each(Object.entries(CHORD_TONES))('%s on every root', (quality, tones) => {
    const wrong = ROOTS.flatMap((root) => {
      const chord = { root, quality: quality as ChordQuality, inversion: 0, octave: 4 };
      const options = { useInversions: false, useOpenVoicings: false, randomizeOctaves: false };
      const got = generateVoicing(chord, options).map(mod12);
      const want = tones.map((tone) => mod12(pitchClass(root) + tone));
      return got.join() === want.join() ? [] : [`${root} ${quality}: ${got.join()} want ${want.join()}`];
    });
    expect(wrong).toEqual([]);
  });
});
