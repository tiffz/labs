import { describe, expect, test } from 'vitest';
import {
  calculateBaseLovePerInteraction,
  calculateFinalLoveGain,
  lovePerPet,
} from './lovePerInteractionSystem';

describe('love per interaction', () => {
  test('is 1 when your home makes nothing', () => {
    expect(calculateBaseLovePerInteraction(0)).toBe(1);
    expect(calculateBaseLovePerInteraction(3)).toBe(1);
  });

  test('adds a quarter of what your home makes each second', () => {
    expect(calculateBaseLovePerInteraction(4)).toBe(2);
    expect(calculateBaseLovePerInteraction(1000)).toBe(251);
  });

  // An old cap of 100 once made late clicks pointless.
  test('has no cap', () => {
    expect(calculateBaseLovePerInteraction(1_000_000)).toBe(250_001);
  });

  test('pays double for a pounce', () => {
    expect(calculateFinalLoveGain(10, 'pouncing')).toBe(20);
    expect(calculateFinalLoveGain(10, 'petting')).toBe(10);
  });

  test('says what the first pet earns', () => {
    expect(lovePerPet(1, {})).toBe(2);
  });
});
