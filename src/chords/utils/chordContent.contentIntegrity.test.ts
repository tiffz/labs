import { describe, expect, it } from 'vitest';
import { ALL_KEYS } from '../../shared/music/musicInputConstants';
import { romanNumeralToChord } from '../../shared/music/chordTheory';
import { generateVoicing } from '../../shared/music/chordVoicing';
import { chordSymbolToTheoryChord } from '../../shared/music/chordSymbolToTheoryChord';
import { parseChordSymbol } from '../../shared/music/chordMatcher';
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

const accidentals = (names: string[]) => names.join('').replace(/[A-G]/g, '').length;

/** A key with more than six sharps or flats goes by its other name: nobody writes in D♭ minor. */
function everydayTonic(tonic: string, mode: Mode): string {
  if (accidentals(spellScale(tonic, mode)) <= 6) return tonic;
  return [...LETTERS]
    .flatMap((letter) => [letter, `${letter}#`, `${letter}b`])
    .filter((name) => pitchClass(name) === pitchClass(tonic))
    .sort((a, b) => accidentals(spellScale(a, mode)) - accidentals(spellScale(b, mode)))[0]!;
}

const DEGREES = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

const chordName = (root: string, quality: string) => `${root} ${quality}`;

describe('roman numerals name the right chord', () => {
  const cases = MODES.flatMap((mode) =>
    ALL_KEYS.flatMap((key) =>
      DEGREES.flatMap((degree, i) =>
        [degree, degree.toLowerCase()].map((roman) => ({
          id: `${key} ${mode} ${roman}`,
          roman: roman as RomanNumeral,
          key,
          mode,
          root: spellScale(everydayTonic(key, mode), mode)[i]!,
          quality: roman === degree ? 'major' : 'minor',
        })),
      ),
    ),
  );

  it('covers 14 numerals in 17 keys and 2 modes', () => {
    expect(cases).toHaveLength(476);
  });

  it('matches the scale spelling and the case of the numeral', () => {
    const wrong = cases.flatMap(({ id, roman, key, mode, root, quality }) => {
      const chord = romanNumeralToChord(roman, key, mode);
      const got = chordName(chord.root, chord.quality);
      return got === chordName(root, quality) ? [] : [`${id}: ${got}, want ${root} ${quality}`];
    });
    expect(wrong).toEqual([]);
  });

  /** Read off printed key signatures, so the letter rule above is itself checked. */
  it.each([
    ['D', 'minor', 'D E F G A Bb C'],
    ['G', 'minor', 'G A Bb C D Eb F'],
    ['Eb', 'minor', 'Eb F Gb Ab Bb Cb Db'],
    ['F#', 'major', 'F# G# A# B C# D# E#'],
    ['Gb', 'major', 'Gb Ab Bb Cb Db Eb F'],
    ['Bb', 'minor', 'Bb C Db Eb F Gb Ab'],
    ['Db', 'minor', 'C# D# E F# G# A B'],
    ['Gb', 'minor', 'F# G# A B C# D E'],
    ['Ab', 'minor', 'G# A# B C# D# E F#'],
    ['D#', 'major', 'Eb F G Ab Bb C D'],
  ] as const)('spells %s %s as %s', (key, mode, scale) => {
    const got = DEGREES.map((degree) => romanNumeralToChord(degree as RomanNumeral, key, mode).root);
    expect(got.join(' ')).toBe(scale);
    expect(spellScale(everydayTonic(key, mode), mode).join(' ')).toBe(scale);
  });

  it('needs no double sharp or double flat in any key', () => {
    const doubled = cases.filter(({ roman, key, mode }) => /##|bb/.test(romanNumeralToChord(roman, key, mode).root));
    expect(doubled.map((c) => c.id)).toEqual([]);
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
/** Every letter, from double flat to double sharp. */
const ROOTS = [...LETTERS].flatMap((letter) => ['bb', 'b', '', '#', '##'].map((mark) => letter + mark));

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

  it('plays the slash bass it is given', () => {
    const options = { useInversions: false, useOpenVoicings: false, randomizeOctaves: false };
    const wrong = ROOTS.filter((bassRoot) => {
      const chord = { root: 'C', quality: 'major' as const, bassRoot };
      return mod12(generateVoicing(chord, options, 'bass')[0]!) !== pitchClass(bassRoot);
    });
    expect(wrong).toEqual([]);
  });

  it('reads a typed symbol on every root', () => {
    const wrong = ROOTS.flatMap((root) =>
      ['', 'm', '7', 'maj7', 'dim'].flatMap((suffix) => {
        const symbol = root + suffix;
        const played = chordSymbolToTheoryChord(symbol)?.root;
        const matched = parseChordSymbol(symbol)?.rootPc;
        return played === root && matched === pitchClass(root) ? [] : [`${symbol}: ${played}, ${matched}`];
      }),
    );
    expect(wrong).toEqual([]);
  });

  it('keeps B♭ with a flat fifth apart from a chord on B double flat', () => {
    expect(chordSymbolToTheoryChord('Bbb5')?.root).toBe('Bb');
    expect(chordSymbolToTheoryChord('Bbb')?.root).toBe('Bbb');
  });
});
