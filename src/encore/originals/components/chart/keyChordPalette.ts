import type { ChordQuality, RomanNumeral } from '../../../../shared/music/chordTypes';
import {
  harmonicModeFromSongKey,
  progressionToChords,
  songKeyToTonic,
} from '../../../../shared/music/chordTheory';
import { transposeSongKey } from '../../../../shared/music/songKeyFormat';
import { parseChordSymbolToken } from '../../../../shared/music/chordProgressionText';
import { spellRootForKey } from '../../../../shared/music/theory/pitchClass';
import type { Key as KeyType } from '../../../../shared/music/chordTypes';

const QUALITY_SUFFIX: Record<ChordQuality, string> = {
  major: '',
  minor: 'm',
  diminished: 'dim',
  augmented: 'aug',
  sus2: 'sus2',
  sus4: 'sus4',
  dominant7: '7',
  major7: 'maj7',
  minor7: 'm7',
};

const MAJOR_PALETTE_ROMANS: RomanNumeral[] = ['I', 'IV', 'V', 'vi', 'ii', 'iii'];
/** `V` is borrowed from harmonic minor: songs in A minor use E as often as Em. */
const MINOR_PALETTE_ROMANS: RomanNumeral[] = ['i', 'iv', 'v', 'V', 'III', 'VI', 'VII'];

function chordToSymbol(chord: { root: string; quality: ChordQuality }): string {
  return `${chord.root}${QUALITY_SUFFIX[chord.quality] ?? ''}`;
}

function spellKey(key: string): KeyType {
  return key.replace(/m$/, '') as KeyType;
}

/** Diatonic chord symbols for the song key — Paint Mode palette defaults. */
export function keyChordPalette(songKey: string): string[] {
  // Split the mode off first: `Am` is not a pitch name, and looking it up gave C's chords.
  const tonic = songKeyToTonic(songKey);
  if (harmonicModeFromSongKey(songKey) === 'major') {
    return [...new Set(progressionToChords(MAJOR_PALETTE_ROMANS, tonic, 'major').map(chordToSymbol))];
  }
  // A minor key is spelled like its relative major (C minor has Eb, not D#).
  const relativeMajor = transposeSongKey(tonic, 3) as KeyType;
  const symbols = progressionToChords(MINOR_PALETTE_ROMANS, tonic, 'minor').map((chord, i) =>
    chordToSymbol({
      root: spellRootForKey(chord.root, relativeMajor),
      // The shared helper reads `VII` as the major key's diminished seventh degree.
      quality: MINOR_PALETTE_ROMANS[i] === 'VII' ? 'major' : chord.quality,
    }),
  );
  return [...new Set(symbols)];
}

/** Diatonic chords with common 7th extensions for quick palette access. */
export function keyChordPaletteSevenths(songKey: string): string[] {
  return keyChordPalette(songKey).map((symbol) => {
    if (symbol.endsWith('dim')) return symbol;
    if (symbol.endsWith('m')) return `${symbol}7`;
    return `${symbol}7`;
  });
}

/** Major triads with maj7 (minor triads use m7 on the 7ths row). */
export function keyChordPaletteMaj7s(songKey: string): string[] {
  return keyChordPalette(songKey)
    .filter((symbol) => !symbol.endsWith('m') && !symbol.endsWith('dim'))
    .map((symbol) => `${symbol}maj7`);
}

/** Sus2 / sus4 color on diatonic roots (skip diminished). */
export function keyChordPaletteSus(songKey: string): string[] {
  const out: string[] = [];
  for (const symbol of keyChordPalette(songKey)) {
    if (symbol.endsWith('dim')) continue;
    const base = symbol.replace(/m$/, '');
    out.push(`${base}sus4`);
    if (!symbol.endsWith('m')) out.push(`${base}sus2`);
  }
  return [...new Set(out)];
}

export type ChordPaletteLayout = {
  triads: string[];
  sevenths: string[];
  maj7s: string[];
  sus: string[];
};

/** Paint-mode palette segments for one song key. */
export function keyChordPaletteLayout(songKey: string): ChordPaletteLayout {
  return {
    triads: keyChordPalette(songKey),
    sevenths: keyChordPaletteSevenths(songKey),
    maj7s: keyChordPaletteMaj7s(songKey),
    sus: keyChordPaletteSus(songKey),
  };
}

const ROOTS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'] as const;
const AUTocomplete_SUFFIXES = ['', 'm', '7', 'maj7', 'm7', 'sus4', 'sus2', 'dim', 'aug'] as const;

/** Autocomplete options for inline custom chord entry. */
export function chordSymbolSuggestions(songKey: string, query = ''): string[] {
  const key = spellKey(songKey);
  const q = query.trim().toLowerCase();
  const options: string[] = [];
  for (const root of ROOTS) {
    const spelled = spellRootForKey(root, key);
    for (const suffix of AUTocomplete_SUFFIXES) {
      const sym = `${spelled}${suffix}`;
      if (parseChordSymbolToken(sym)) options.push(sym);
    }
  }
  const unique = [...new Set(options)];
  if (!q) return unique.slice(0, 40);
  return unique.filter((sym) => sym.toLowerCase().includes(q)).slice(0, 24);
}
