import { describe, expect, it } from 'vitest';
import { chordSymbolToTheoryChord } from './chordSymbolToTheoryChord';

describe('chordSymbolToTheoryChord', () => {
  it('parses minor, slash, maj7, and sus chords for playback', () => {
    expect(chordSymbolToTheoryChord('Dm')).toEqual({
      root: 'D',
      quality: 'minor',
      bassRoot: undefined,
      inversion: 0,
      octave: 4,
    });
    expect(chordSymbolToTheoryChord('Bbmaj7/D')).toEqual({
      root: 'Bb',
      quality: 'major7',
      bassRoot: 'D',
      inversion: 0,
      octave: 4,
    });
    expect(chordSymbolToTheoryChord('Gm/D')).toEqual({
      root: 'G',
      quality: 'minor',
      bassRoot: 'D',
      inversion: 0,
      octave: 4,
    });
    expect(chordSymbolToTheoryChord('Asus4')).toEqual({
      root: 'A',
      quality: 'sus4',
      bassRoot: undefined,
      inversion: 0,
      octave: 4,
    });
  });
});

describe('extended chords play their nearest quality', () => {
  it.each([
    ['Dm9', 'minor7'],
    ['Cmaj9', 'major7'],
    ['CM7', 'major7'],
    ['CM', 'major'],
    ['cmaj7', 'major7'],
    ['G13', 'dominant7'],
    ['E7#9', 'dominant7'],
    ['G7sus4', 'sus4'],
    ['Bm7b5', 'diminished'],
    ['C°', 'diminished'],
    ['C+', 'augmented'],
    ['Am6', 'minor'],
    ['Cm(maj7)', 'minor'],
    ['C6/9', 'major'],
    ['Cadd9', 'major'],
  ])('%s → %s', (symbol, quality) => {
    expect(chordSymbolToTheoryChord(symbol)?.quality).toBe(quality);
  });

  it('keeps the bass note', () => {
    expect(chordSymbolToTheoryChord('F#m9/C#')).toMatchObject({ root: 'F#', quality: 'minor7', bassRoot: 'C#' });
  });

  it('rejects words', () => {
    for (const word of ['Bed', 'Get', 'Add', 'Chorus']) expect(chordSymbolToTheoryChord(word)).toBeNull();
  });
});
