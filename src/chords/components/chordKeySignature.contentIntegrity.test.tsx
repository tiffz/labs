// @vitest-environment jsdom
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DISPLAY_KEYS_12 } from '../../shared/music/musicInputConstants';
import type { ChordProgressionState } from '../types';
import ChordScoreRenderer from './ChordScoreRenderer';

/**
 * The key signature drawn on the staff, for every key Chords offers.
 *
 * The expected count comes from the scale itself: use each letter once, follow the step pattern,
 * and count the sharps and flats that result. No key signature table is involved.
 */
const LETTERS = 'CDEFGAB';
const NATURAL = [0, 2, 4, 5, 7, 9, 11];
const STEPS = { major: [2, 2, 1, 2, 2, 2, 1], minor: [2, 1, 2, 2, 1, 2, 2] } as const;

function signatureFor(tonic: string, mode: keyof typeof STEPS): string {
  const first = LETTERS.indexOf(tonic[0]!);
  let target = NATURAL[first]! + (tonic[1] === '#' ? 1 : tonic[1] === 'b' ? -1 : 0);
  let marks = '';
  STEPS[mode].forEach((step, i) => {
    const shift = ((((target - NATURAL[(first + i) % 7]! + 6) % 12) + 12) % 12) - 6;
    marks += (shift < 0 ? 'b' : '#').repeat(Math.abs(shift));
    target += step;
  });
  return marks;
}

/** Db minor needs eight flats, which no key signature can show. Players write it as C# minor. */
const HAS_NO_SIGNATURE = new Set(['Db minor']);

const baseState: ChordProgressionState = {
  progression: { name: 'One chord', progression: ['I'] },
  key: 'C',
  tempo: 120,
  timeSignature: { numerator: 4, denominator: 4 },
  stylingStrategy: 'one-per-beat',
  voicingOptions: { useInversions: false, useOpenVoicings: false, randomizeOctaves: false },
  soundType: 'piano',
  measuresPerChord: 1,
};

const cases = (['major', 'minor'] as const).flatMap((mode) =>
  DISPLAY_KEYS_12.map((tonic) => [`${tonic} ${mode}`, signatureFor(tonic, mode)] as const),
).filter(([key]) => !HAS_NO_SIGNATURE.has(key));

afterEach(cleanup);

/** The music font's flat and sharp: https://w3c.github.io/smufl/latest/tables/standard-accidentals-12-edo.html */
const MARKS: Record<string, string> = {
  [String.fromCodePoint(0xe260)]: 'b',
  [String.fromCodePoint(0xe262)]: '#',
};

describe('the staff shows the right key signature', () => {
  it('covers 12 keys in 2 modes, less the one that has no signature', () => {
    expect(cases).toHaveLength(23);
  });

  it.each(cases)('%s', async (key, want) => {
    const { container } = render(<ChordScoreRenderer state={{ ...baseState, key }} />);
    await waitFor(() => expect(container.querySelector('.vf-stavenote')).toBeInTheDocument());

    const drawn = [...container.querySelectorAll('.vf-keysignature')].map((group) =>
      [...(group.textContent ?? '')].map((glyph) => MARKS[glyph] ?? `unknown ${glyph}`).join(''),
    );
    // One on the treble staff and one on the bass, or none at all when the key has no marks.
    expect(drawn).toEqual(want === '' ? [] : [want, want]);
  });
});
