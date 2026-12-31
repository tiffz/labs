import { romanNumeralToChord } from './chordTheory';
import type { ChordQuality, Key, RomanNumeral } from './chordTypes';
import { ALL_KEYS } from './randomization';
import { pitchClassForNote, spellRootForKey } from './theory/pitchClass';
import { CHORD_ACCIDENTAL, CHORD_ROOT, CHORD_SYMBOL_TOKEN_RE_I } from './chordSymbolTokenPattern';
import { splitProgressionInput } from './chordProgressionSeparators';

export { splitProgressionInput, normalizeProgressionSeparators, joinProgressionTokens, CHORD_PROGRESSION_SEPARATOR_EXAMPLES } from './chordProgressionSeparators';

const ROMAN_TOKEN_REGEX = /^(?:I|II|III|IV|V|VI|VII|i|ii|iii|iv|v|vi|vii[°o]?)$/;

/**
 * `VII` was diminished until 2026-12-30 and is major since. A link that holds one says `numerals=2`
 * when it means major; without that mark it keeps the chord it was saved with.
 */
export const NUMERALS_PARAM = 'numerals';
export const NUMERALS_MARK = '2';

/** Progression text from a link without the mark: `VII` becomes the `vii°` it was heard as. */
export function readUnmarkedNumerals(text: string): string {
  return text.replace(/\bVII\b(?!°)/g, 'vii°');
}

export function needsNumeralsMark(text: string): boolean {
  return readUnmarkedNumerals(text) !== text;
}

const CHORD_SYMBOL_SUFFIX =
  '(maj7|m7|min7|min|maj|m|M|7|sus|sus2|sus4|dim|dim7|aug|6|m6|9|m9|add9)?';
const CHORD_SYMBOL_PARSE_RE = new RegExp(
  `^(${CHORD_ROOT})${CHORD_SYMBOL_SUFFIX}(?:\\/(${CHORD_ROOT}))?$`,
  'i',
);
const CHORD_TOKEN_REGEX = CHORD_SYMBOL_PARSE_RE;

const CHORD_SYMBOL_PARTS_RE = new RegExp(
  `^([A-Ga-g]${CHORD_ACCIDENTAL})(.*?)(?:\\/([A-Ga-g]${CHORD_ACCIDENTAL}))?$`,
);

/**
 * Nearest playable quality for a chart suffix, or null when it is not a chord suffix.
 *
 * `ChordQuality` has nine values, so richer chords keep their third and seventh and lose the
 * colour notes: `Dm9` plays as `Dm7`, `E7#9` as `E7`. The symbol on the chart never changes.
 *
 * Only `M` versus `m` is case-sensitive. Lowercasing first made `CM7` play as C minor 7.
 */
function chordQualityFromSuffix(rawSuffix: string): ChordQuality | null {
  if (!CHORD_SYMBOL_TOKEN_RE_I.test(`C${rawSuffix}`)) return null;
  const suffix = rawSuffix.replace(/^M(?![a-z])/, 'maj').toLowerCase().replace(/[()]/g, '');

  if (/^(?:dim|°|ø)/.test(suffix) || /^m(?:in)?7b5/.test(suffix)) return 'diminished';
  if (/^(?:aug|\+)/.test(suffix) || /^7?#5/.test(suffix)) return 'augmented';
  if (/sus2/.test(suffix)) return 'sus2';
  if (/sus/.test(suffix)) return 'sus4';
  if (/^(?:maj|Δ|δ)/.test(suffix)) return /^(?:maj(?:7|9|11|13)|Δ|δ)/.test(suffix) ? 'major7' : 'major';
  // Minor-major chords (CmMaj7) have no match; the plain minor triad is the part they share.
  if (/^m(?:in)?(?:maj|m)/.test(suffix)) return 'minor';
  if (/^m/.test(suffix)) return /^m(?:in)?(?:7|9|11|13)/.test(suffix) ? 'minor7' : 'minor';
  if (/^(?:7|9|11|13)/.test(suffix)) return 'dominant7';
  return 'major';
}

const MAJOR_DIATONIC_QUALITY_BY_DEGREE: Record<number, ChordQuality[]> = {
  1: ['major', 'major7'],
  2: ['minor', 'minor7'],
  3: ['minor', 'minor7'],
  4: ['major', 'major7'],
  5: ['major', 'dominant7'],
  6: ['minor', 'minor7'],
  7: ['diminished'],
};

const ROMAN_BY_DEGREE: Record<number, RomanNumeral> = {
  1: 'I',
  2: 'ii',
  3: 'iii',
  4: 'IV',
  5: 'V',
  6: 'vi',
  7: 'vii',
};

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

export interface ParsedChordToken {
  root: string;
  quality: ChordQuality;
  bassRoot?: string;
}

export interface ParsedProgressionText {
  isValid: boolean;
  format: 'empty' | 'roman' | 'chord' | 'invalid';
  tokens: string[];
  chordSymbols: string[];
  romanNumerals: RomanNumeral[];
  romanNumeralDisplay: string[];
  inferredKey: Key | null;
  resolvedKey: Key | null;
  resolvedChordSymbols: string[];
  resolvedDisplay: string;
}

export interface ParseProgressionTextOptions {
  keyAware?: boolean;
  inferKey?: boolean;
}

function tokenizeProgressionInput(input: string): string[] {
  return splitProgressionInput(input);
}

function spellRoot(root: string, key: Key): string {
  return spellRootForKey(root, key);
}

function buildChordSymbolPreservingSpelling(token: ParsedChordToken): string {
  const slashSuffix = token.bassRoot ? `/${token.bassRoot}` : '';
  return `${token.root}${QUALITY_SUFFIX[token.quality] ?? ''}${slashSuffix}`;
}

export function parseChordSymbolToken(token: string): ParsedChordToken | null {
  const match = token.match(CHORD_SYMBOL_PARTS_RE);
  if (!match) return null;
  const root = `${match[1]?.[0]?.toUpperCase() ?? 'C'}${(match[1] ?? '').slice(1)}`;
  const bassRootRaw = match[3];
  const bassRoot = bassRootRaw
    ? `${bassRootRaw[0]?.toUpperCase() ?? 'C'}${bassRootRaw.slice(1)}`
    : undefined;
  const quality = chordQualityFromSuffix(match[2] ?? '');
  if (!quality) return null;
  return { root, quality, bassRoot };
}

function normalizeChordToken(token: string, key: Key): string | null {
  const parsed = parseChordSymbolToken(token);
  if (!parsed) return null;
  const slashSuffix = parsed.bassRoot ? `/${spellRoot(parsed.bassRoot, key)}` : '';
  return `${spellRoot(parsed.root, key)}${QUALITY_SUFFIX[parsed.quality] ?? ''}${slashSuffix}`;
}

function romanToChordSymbols(romanTokens: RomanNumeral[], key: Key): string[] {
  return romanTokens.map((token) => {
    const chord = romanNumeralToChord(token, key);
    return `${chord.root}${QUALITY_SUFFIX[chord.quality] ?? ''}`;
  });
}

function getMajorScalePitchClasses(key: Key): number[] {
  const tonicPc = pitchClassForNote(key);
  if (tonicPc === null) return [];
  const majorScaleIntervals = [0, 2, 4, 5, 7, 9, 11];
  return majorScaleIntervals.map((interval) => (tonicPc + interval) % 12);
}

function findDegreeInKey(chordRootPc: number, key: Key): number | null {
  const degrees = getMajorScalePitchClasses(key);
  const index = degrees.findIndex((pitchClass) => pitchClass === chordRootPc);
  return index >= 0 ? index + 1 : null;
}

function chordFitsDiatonicMajor(token: ParsedChordToken, key: Key): boolean {
  const rootPc = pitchClassForNote(token.root);
  if (rootPc === null) return false;
  const degree = findDegreeInKey(rootPc, key);
  if (!degree) return false;
  return (
    MAJOR_DIATONIC_QUALITY_BY_DEGREE[degree]?.includes(token.quality) ?? false
  );
}

/** The triad under a seventh chord: a numeral keeps only that. */
function triadQuality(quality: ChordQuality): ChordQuality {
  if (quality === 'dominant7' || quality === 'major7') return 'major';
  return quality === 'minor7' ? 'minor' : quality;
}

function romanForDegree(degree: number, quality: ChordQuality): RomanNumeral | undefined {
  return degree === 7 && quality === 'diminished' ? 'vii°' : ROMAN_BY_DEGREE[degree];
}

function chordTokensToRoman(
  tokens: ParsedChordToken[],
  key: Key
): RomanNumeral[] | null {
  const converted: RomanNumeral[] = [];
  for (const token of tokens) {
    const rootPc = pitchClassForNote(token.root);
    if (rootPc === null) return null;
    const degree = findDegreeInKey(rootPc, key);
    if (!degree) return null;
    if (
      !(
        MAJOR_DIATONIC_QUALITY_BY_DEGREE[degree]?.includes(token.quality) ??
        false
      )
    )
      return null;
    const roman = romanForDegree(degree, token.quality);
    if (!roman) return null;
    converted.push(roman);
  }
  return converted;
}

function qualityToRomanSuffix(quality: ChordQuality): string {
  switch (quality) {
    case 'sus2':
      return 'sus2';
    case 'sus4':
      return 'sus4';
    case 'dominant7':
      return '7';
    case 'major7':
      return 'maj7';
    case 'minor7':
      return 'm7';
    case 'augmented':
      return 'aug';
    case 'diminished':
      return 'dim';
    default:
      return '';
  }
}

function tokenToRomanDisplay(token: ParsedChordToken, key: Key): string | null {
  const rootPc = pitchClassForNote(token.root);
  if (rootPc === null) return null;
  const degree = findDegreeInKey(rootPc, key);
  if (!degree) return null;
  const roman = ROMAN_BY_DEGREE[degree];
  if (!roman) return null;
  const qualitySuffix = qualityToRomanSuffix(token.quality);
  if (!token.bassRoot) return `${roman}${qualitySuffix}`;

  const bassPc = pitchClassForNote(token.bassRoot);
  if (bassPc === null) return `${roman}${qualitySuffix}`;
  const bassDegree = findDegreeInKey(bassPc, key);
  if (!bassDegree) return `${roman}${qualitySuffix}/${token.bassRoot}`;
  return `${roman}${qualitySuffix}/${bassDegree}`;
}

function findBestDiatonicFit(
  tokens: ParsedChordToken[],
  selectedKey: Key
): { key: Key; romanNumerals: RomanNumeral[]; chordSymbols: string[] } | null {
  let best:
    | {
        key: Key;
        romanNumerals: RomanNumeral[];
        chordSymbols: string[];
        score: number;
      }
    | null = null;

  for (const key of ALL_KEYS) {
    const romanNumerals = chordTokensToRoman(tokens, key);
    if (!romanNumerals || romanNumerals.length < 2) continue;
    const chordSymbols = tokens.map(buildChordSymbolPreservingSpelling);
    const firstDegreeBonus = romanNumerals[0] === 'I' ? 1 : 0;
    const selectedKeyBonus = key === selectedKey ? 0.2 : 0;
    const score = firstDegreeBonus + selectedKeyBonus;
    if (!best || score > best.score) {
      best = { key, romanNumerals, chordSymbols, score };
    }
  }

  if (!best) return null;
  return {
    key: best.key,
    romanNumerals: best.romanNumerals,
    chordSymbols: best.chordSymbols,
  };
}

function rootPatternToRoman(tokens: ParsedChordToken[], key: Key): RomanNumeral[] | null {
  const converted: RomanNumeral[] = [];
  for (const token of tokens) {
    const rootPc = pitchClassForNote(token.root);
    if (rootPc === null) return null;
    const degree = findDegreeInKey(rootPc, key);
    if (!degree) return null;
    const roman = romanForDegree(degree, token.quality);
    if (!roman) return null;
    converted.push(roman);
  }
  return converted;
}

function findBestRootPatternFit(
  tokens: ParsedChordToken[],
  selectedKey: Key
): { key: Key; romanNumerals: RomanNumeral[]; chordSymbols: string[] } | null {
  let best:
    | {
        key: Key;
        score: number;
        romanNumerals: RomanNumeral[];
        chordSymbols: string[];
      }
    | null = null;

  for (const key of ALL_KEYS) {
    const romanNumerals = rootPatternToRoman(tokens, key);
    if (!romanNumerals || romanNumerals.length < 2) continue;
    const qualityMatches = tokens.reduce((sum, token, index) => {
      const roman = romanNumerals[index];
      if (!roman) return sum;
      return sum + (triadQuality(token.quality) === romanNumeralToChord(roman, key).quality ? 1 : 0);
    }, 0);
    const selectedKeyBonus = key === selectedKey ? 0.2 : 0;
    const score = qualityMatches + selectedKeyBonus;
    if (!best || score > best.score) {
      best = {
        key,
        score,
        romanNumerals,
        chordSymbols: tokens.map(buildChordSymbolPreservingSpelling),
      };
    }
  }

  if (!best) return null;
  return {
    key: best.key,
    romanNumerals: best.romanNumerals,
    chordSymbols: best.chordSymbols,
  };
}

export function inferKeyFromChordSymbols(chordSymbols: string[]): Key | null {
  const parsedTokens = chordSymbols.map(parseChordSymbolToken);
  if (parsedTokens.some((token) => token === null)) return null;
  const concreteTokens = parsedTokens.filter(Boolean) as ParsedChordToken[];
  if (concreteTokens.length === 0) return null;

  let bestKey: Key | null = null;
  let bestScore = -1;
  const flatTokenCount = chordSymbols.filter((token) => token.includes('b')).length;
  const sharpTokenCount = chordSymbols.filter((token) => token.includes('#')).length;

  ALL_KEYS.forEach((key) => {
    const score = concreteTokens.reduce((sum, token, index) => {
      if (!chordFitsDiatonicMajor(token, key)) return sum;
      const tonicMatchBonus =
        index === 0 && spellRoot(token.root, key) === key ? 1.2 : 0;
      return sum + 1 + tonicMatchBonus;
    }, 0);
    const spellingPreferenceBonus =
      flatTokenCount > sharpTokenCount && key.includes('b')
        ? 0.15
        : sharpTokenCount > flatTokenCount && key.includes('#')
          ? 0.15
          : 0;
    const weightedScore = score + spellingPreferenceBonus;
    if (weightedScore > bestScore) {
      bestScore = weightedScore;
      bestKey = key;
    }
  });

  return bestScore > 0 ? bestKey : null;
}

export function parseProgressionText(
  input: string,
  selectedKey: Key,
  options: ParseProgressionTextOptions = {}
): ParsedProgressionText {
  const keyAware = options.keyAware ?? true;
  const inferKey = options.inferKey ?? true;
  const tokens = tokenizeProgressionInput(input);
  if (tokens.length === 0) {
    return {
      isValid: true,
      format: 'empty',
      tokens: [],
      chordSymbols: [],
      romanNumerals: [],
      romanNumeralDisplay: [],
      inferredKey: null,
      resolvedKey: null,
      resolvedChordSymbols: [],
      resolvedDisplay: '',
    };
  }

  if (tokens.every((token) => ROMAN_TOKEN_REGEX.test(token))) {
    const romanTokens = tokens.map((token) => token.replace('o', '°') as RomanNumeral);
    return {
      isValid: true,
      format: 'roman',
      tokens,
      romanNumerals: romanTokens,
      chordSymbols: romanToChordSymbols(romanTokens, selectedKey),
      inferredKey: selectedKey,
      romanNumeralDisplay: romanTokens,
      resolvedKey: selectedKey,
      resolvedChordSymbols: romanToChordSymbols(romanTokens, selectedKey),
      resolvedDisplay: romanToChordSymbols(romanTokens, selectedKey).join('–'),
    };
  }

  if (tokens.every((token) => CHORD_TOKEN_REGEX.test(token))) {
    const inferredKeyCandidate = inferKey ? inferKeyFromChordSymbols(tokens) : null;
    const inferredKey = inferredKeyCandidate ?? selectedKey;
    const parsedTokens = tokens.map(parseChordSymbolToken);
    if (parsedTokens.some((token) => token === null)) {
      return {
        isValid: false,
        format: 'invalid',
        tokens,
        chordSymbols: [],
        romanNumerals: [],
      romanNumeralDisplay: [],
        inferredKey: null,
        resolvedKey: null,
        resolvedChordSymbols: [],
        resolvedDisplay: '',
      };
    }
    const mappingKey = keyAware ? inferredKey : selectedKey;
    const normalizedSymbols = tokens
      .map((token) => normalizeChordToken(token, mappingKey))
      .filter(Boolean) as string[];
    let romanNumerals =
      chordTokensToRoman(parsedTokens as ParsedChordToken[], mappingKey) ?? [];
    let effectiveKey = mappingKey;
    let effectiveSymbols = normalizedSymbols;
    if (romanNumerals.length < 2 && inferKey) {
      const fitted = findBestDiatonicFit(
        parsedTokens as ParsedChordToken[],
        selectedKey
      );
      if (fitted) {
        romanNumerals = fitted.romanNumerals;
        effectiveKey = fitted.key;
        effectiveSymbols = fitted.chordSymbols;
      } else {
        const rootPatternFit = findBestRootPatternFit(
          parsedTokens as ParsedChordToken[],
          selectedKey
        );
        if (rootPatternFit) {
          romanNumerals = rootPatternFit.romanNumerals;
          effectiveKey = rootPatternFit.key;
          effectiveSymbols = rootPatternFit.chordSymbols;
        }
      }
    }
    const effectiveParsedTokens = effectiveSymbols
      .map(parseChordSymbolToken)
      .filter(Boolean) as ParsedChordToken[];
    const romanNumeralDisplay = effectiveParsedTokens
      .map((token) => tokenToRomanDisplay(token, effectiveKey))
      .filter(Boolean) as string[];
    return {
      isValid: true,
      format: 'chord',
      tokens,
      chordSymbols: effectiveSymbols,
      romanNumerals,
      romanNumeralDisplay,
      inferredKey: effectiveKey,
      resolvedKey: effectiveKey,
      resolvedChordSymbols: effectiveSymbols,
      resolvedDisplay: effectiveSymbols.join('–'),
    };
  }

  return {
    isValid: false,
    format: 'invalid',
    tokens,
    chordSymbols: [],
    romanNumerals: [],
    romanNumeralDisplay: [],
    inferredKey: null,
    resolvedKey: null,
    resolvedChordSymbols: [],
    resolvedDisplay: '',
  };
}
