import { describe, expect, it } from 'vitest';
import { parseChordSymbol } from '../../../../shared/music/chordMatcher';
import { chordSymbolToRomanDisplay } from '../../../../shared/music/chordSymbolDisplay';
import { chordSymbolToTheoryChord } from '../../../../shared/music/chordSymbolToTheoryChord';
import { DISPLAY_KEYS_12 } from '../../../../shared/music/musicInputConstants';
import { keyChordPaletteLayout, keyChordPaletteMaj7s, keyChordPaletteSus } from './keyChordPalette';

describe('keyChordPalette', () => {
  it('includes maj7 and sus segments for a major key', () => {
    const layout = keyChordPaletteLayout('F');
    expect(layout.triads.length).toBeGreaterThan(0);
    expect(layout.sevenths.length).toBe(layout.triads.length);
    expect(layout.maj7s).toEqual(keyChordPaletteMaj7s('F'));
    expect(layout.maj7s.every((c) => c.endsWith('maj7'))).toBe(true);
    expect(layout.sus).toEqual(keyChordPaletteSus('F'));
    expect(layout.sus.some((c) => c.includes('sus4'))).toBe(true);
  });

  it.each([
    ['Am', ['Am', 'Dm', 'Em', 'E', 'C', 'F', 'G']],
    ['Cm', ['Cm', 'Fm', 'Gm', 'G', 'Eb', 'Ab', 'Bb']],
    ['Dm', ['Dm', 'Gm', 'Am', 'A', 'F', 'Bb', 'C']],
    ['Ebm', ['Ebm', 'Abm', 'Bbm', 'Bb', 'Gb', 'Cb', 'Db']],
    ['Dbm', ['C#m', 'F#m', 'G#m', 'G#', 'E', 'A', 'B']],
    ['Abm', ['G#m', 'C#m', 'D#m', 'D#', 'B', 'E', 'F#']],
    ['F#m', ['F#m', 'Bm', 'C#m', 'C#', 'A', 'D', 'E']],
  ])('offers the chords of %s, not of C', (key, triads) => {
    expect(keyChordPaletteLayout(key).triads).toEqual(triads);
  });

  it('offers only chords that play, in every key', () => {
    const bad = DISPLAY_KEYS_12.flatMap((root) => [root, `${root}m`]).flatMap((key) =>
      Object.values(keyChordPaletteLayout(key))
        .flat()
        .filter((symbol) => {
          const chord = chordSymbolToTheoryChord(symbol);
          return /##|bb/.test(symbol) || !chord || !parseChordSymbol(symbol) || chordSymbolToRomanDisplay(symbol, key) === symbol;
        })
        .map((symbol) => `${key}: ${symbol}`),
    );
    expect(bad).toEqual([]);
  });

  it('keeps the major palette', () => {
    expect(keyChordPaletteLayout('C').triads).toEqual(['C', 'F', 'G', 'Am', 'Dm', 'Em']);
  });
});
