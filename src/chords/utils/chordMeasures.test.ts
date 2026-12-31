import { describe, expect, it } from 'vitest';
import { generateVoicing } from '../../shared/music/chordVoicing';
import { progressionToChordsInSongKey } from '../../shared/music/chordTheory';
import type { ChordStylingStrategy } from '../types';
import { buildMeasure, formatMeasure } from './chordMeasures';
import { generateStyledChordNotes } from './chordStyling';

const VOICING = { useInversions: false, useOpenVoicings: false, randomizeOctaves: false };
const TWO_FOUR = { numerator: 2, denominator: 4 };

/** Cm, Ab, Eb and Bb, spaced as the score draws them. */
const measures = (style: ChordStylingStrategy) =>
  progressionToChordsInSongKey(['vi', 'IV', 'I', 'V'], 'Eb').map((chord) => {
    const styled = generateStyledChordNotes(
      chord,
      generateVoicing(chord, VOICING, 'treble'),
      generateVoicing(chord, VOICING, 'bass'),
      style,
      TWO_FOUR,
    );
    const measure = buildMeasure(styled, { key: 'Eb', timeSignature: TWO_FOUR });
    formatMeasure(measure, 200);
    return [...measure.trebleNotes, ...measure.bassNotes];
  });

describe('formatMeasure', () => {
  it('draws each bass note straight under the chord it sounds with', () => {
    for (const notes of measures('one-per-beat')) {
      expect(notes.map((note) => note.getXShift())).toEqual(notes.map(() => 0));
    }
  });

  it('keeps every rest on the middle line of its own staff', () => {
    const rests = measures('oom-pahs')
      .flat()
      .filter((note) => note.isRest());
    expect(rests).toHaveLength(8);
    expect(rests.map((rest) => rest.getKeyLine(0))).toEqual(rests.map(() => 3));
  });
});
