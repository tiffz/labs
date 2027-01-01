import { describe, expect, it } from 'vitest';
import { calculatePerceptualScore, clampColorState, colorStateToHex } from './perceptualScore';

describe('calculatePerceptualScore', () => {
  it('passes identical colors with 0 deltaE and 100 accuracy', () => {
    const color = { h: 220, c: 0.08, l: 0.55 };
    const result = calculatePerceptualScore(color, color, 5.0);
    expect(result.pass).toBe(true);
    expect(result.deltaE).toBe(0);
    expect(result.accuracyRating).toBe(100);
  });

  it('fails clearly different hues and clamps accuracyRating at 0', () => {
    const target = { h: 30, c: 0.12, l: 0.6 };
    const input = { h: 210, c: 0.12, l: 0.6 };
    const result = calculatePerceptualScore(target, input, 3.5);
    expect(result.pass).toBe(false);
    expect(result.deltaE).toBeGreaterThan(25);
    expect(result.accuracyRating).toBe(0);
  });

  it('passes at exact deltaE === maxDeltaE and scales accuracy linearly inside (0, 25)', () => {
    const target = { h: 100, c: 0.05, l: 0.5 };
    const input = { h: 105, c: 0.06, l: 0.52 };
    const measured = calculatePerceptualScore(target, input, 5.0);
    expect(measured.deltaE).toBeGreaterThan(1.0);
    expect(measured.deltaE).toBeLessThan(5.0);
    expect(measured.pass).toBe(true);
    expect(measured.accuracyRating).toBeCloseTo(100 - measured.deltaE * 4, 6);

    const exactBoundary = calculatePerceptualScore(target, input, measured.deltaE);
    expect(exactBoundary.pass).toBe(true);

    const justBelowBoundary = calculatePerceptualScore(target, input, measured.deltaE - 0.001);
    expect(justBelowBoundary.pass).toBe(false);
  });
});

describe('colorStateToHex', () => {
  it('converts a valid Oklch state to a 6-digit hex string', () => {
    expect(colorStateToHex({ h: 0, c: 0, l: 1 })).toBe('#ffffff');
    expect(colorStateToHex({ h: 0, c: 0, l: 0 })).toBe('#000000');
  });

  it('falls back to black when the color state is non-finite', () => {
    expect(colorStateToHex({ h: Number.NaN, c: Number.NaN, l: Number.NaN })).toBe('#000000');
  });
});

describe('clampColorState', () => {
  it('wraps negative and >=360 hues into [0, 360) and clamps chroma and lightness', () => {
    expect(clampColorState({ h: -30, c: -0.1, l: -0.5 })).toEqual({ h: 330, c: 0, l: 0 });
    expect(clampColorState({ h: 725, c: 0.9, l: 1.5 })).toEqual({ h: 5, c: 0.4, l: 1 });
    expect(clampColorState({ h: 180, c: 0.2, l: 0.5 })).toEqual({ h: 180, c: 0.2, l: 0.5 });
  });
});
