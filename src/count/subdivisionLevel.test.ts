import { describe, expect, it } from 'vitest';
import {
  DEFAULT_EIGHTH_VOL,
  DEFAULT_SIXTEENTH_VOL,
  ensureAudibleSubdivisionVolumes,
  subdivisionLevelFor,
  translateSubdivisionLevel,
} from './subdivisionLevel';

const FOUR_FOUR = { numerator: 4, denominator: 4 };
const THREE_FOUR = { numerator: 3, denominator: 4 };
const SIX_EIGHT = { numerator: 6, denominator: 8 };
const SEVEN_EIGHT = { numerator: 7, denominator: 8 };

describe('subdivisionLevelFor', () => {
  it('keeps levels the time signature offers and falls back for unsupported ones', () => {
    expect(subdivisionLevelFor(FOUR_FOUR, 'swing8')).toBe('swing8');
    expect(subdivisionLevelFor(SIX_EIGHT, 4)).toBe(4);
    expect(subdivisionLevelFor(SIX_EIGHT, 3)).toBe(2);
    expect(subdivisionLevelFor(SIX_EIGHT, 'swing8')).toBe(2);
    expect(subdivisionLevelFor(SIX_EIGHT, 1)).toBe(2);
  });
});

describe('translateSubdivisionLevel', () => {
  it('preserves exact level when denominator does not change', () => {
    expect(translateSubdivisionLevel(FOUR_FOUR, THREE_FOUR, 'swing8')).toBe('swing8');
    expect(translateSubdivisionLevel(FOUR_FOUR, THREE_FOUR, 3)).toBe(3);
    expect(translateSubdivisionLevel(SIX_EIGHT, SEVEN_EIGHT, 2)).toBe(2);
    expect(translateSubdivisionLevel(SIX_EIGHT, SEVEN_EIGHT, 4)).toBe(4);
  });

  it('maps /4 → /8 by musical meaning instead of raw slot count', () => {
    expect(translateSubdivisionLevel(FOUR_FOUR, SIX_EIGHT, 1)).toBe(2); // ♩ → ♪ (pulse-only)
    expect(translateSubdivisionLevel(FOUR_FOUR, SIX_EIGHT, 2)).toBe(4); // ÷2 → ÷2 (duple)
    expect(translateSubdivisionLevel(FOUR_FOUR, SIX_EIGHT, 4)).toBe(4); // ÷4 → ÷2 (sixteenths)
    expect(translateSubdivisionLevel(FOUR_FOUR, SIX_EIGHT, 3)).toBe(2); // ÷3 → ♪ (no /8 triplet)
    expect(translateSubdivisionLevel(FOUR_FOUR, SIX_EIGHT, 'swing8')).toBe(2); // Sw♪ → ♪
  });

  it('maps /8 → /4 by musical meaning instead of raw slot count', () => {
    expect(translateSubdivisionLevel(SIX_EIGHT, FOUR_FOUR, 2)).toBe(1); // ♪ → ♩ (pulse-only)
    expect(translateSubdivisionLevel(SIX_EIGHT, FOUR_FOUR, 4)).toBe(2); // ÷2 → ÷2 (duple)
  });
});

describe('ensureAudibleSubdivisionVolumes', () => {
  it('raises silent eighth/sixteenth channels only when needed', () => {
    const base = { accent: 1, quarter: 0.8, eighth: 0, sixteenth: 0 };
    expect(ensureAudibleSubdivisionVolumes(base, 1)).toBe(base);
    expect(ensureAudibleSubdivisionVolumes(base, 2)).toEqual({
      ...base,
      eighth: DEFAULT_EIGHTH_VOL,
    });
    expect(ensureAudibleSubdivisionVolumes(base, 4)).toEqual({
      ...base,
      eighth: DEFAULT_EIGHTH_VOL,
      sixteenth: DEFAULT_SIXTEENTH_VOL,
    });
  });
});
