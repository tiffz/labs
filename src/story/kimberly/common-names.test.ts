import { describe, expect, it } from 'vitest';
import { FEMALE_FIRST_NAMES, LAST_NAMES, MALE_FIRST_NAMES } from './common-names';
import { femaleFullName, maleFullName } from './realistic-names';

describe('common names', () => {
  it.each([
    ['female first', FEMALE_FIRST_NAMES, 300],
    ['male first', MALE_FIRST_NAMES, 300],
    ['last', LAST_NAMES, 1000],
  ])('has enough %s names, each once', (_kind, names, enough) => {
    expect(names.length).toBeGreaterThanOrEqual(enough);
    expect(new Set(names).size).toBe(names.length);
  });

  it('gives a woman a female first name and a man a male one', () => {
    for (let i = 0; i < 50; i++) {
      expect(FEMALE_FIRST_NAMES).toContain(femaleFullName().split(' ')[0]);
      expect(MALE_FIRST_NAMES).toContain(maleFullName().split(' ')[0]);
    }
  });
});
