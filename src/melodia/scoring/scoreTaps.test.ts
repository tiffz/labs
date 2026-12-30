import { describe, expect, it } from 'vitest';
import { parseTune } from '../curriculum/notation';
import { scoreTaps } from './scoreTaps';

const TUNE = parseTune('t', 'd4 r8 r8 m2 | z4 d4 d2', { bpm: 60 });
const EXACT = [0, 1, 1.5, 2, 5, 6];

describe('scoreTaps', () => {
  it('passes an exact take, and one that is steadily late', () => {
    expect(scoreTaps(EXACT, TUNE)).toMatchObject({ right: 6, total: 6, extra: 0 });
    expect(scoreTaps(EXACT.map((t) => t + 0.25), TUNE)).toMatchObject({ right: 6, extra: 0 });
  });

  it('does not pass a steady beat, or tapping as fast as you can', () => {
    const beat = scoreTaps([0, 1, 2, 3, 4, 5, 6, 7], TUNE);
    expect(beat.hits).toEqual([true, true, false, true, true, true]);
    expect(beat.extra).toBe(3);
    expect(scoreTaps(Array.from({ length: 80 }, (_, i) => i * 0.1), TUNE).extra).toBeGreaterThan(60);
  });

  it('marks the note that was missed, and gives one tap to one note', () => {
    expect(scoreTaps([0, 1, 2, 5, 6], TUNE).hits).toEqual([true, true, false, true, true, true]);
    expect(scoreTaps([], TUNE)).toMatchObject({ right: 0, extra: 0 });
  });
});
