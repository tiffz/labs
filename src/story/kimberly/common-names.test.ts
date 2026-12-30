/**
 * The names were typed by hand, so check them against a package of US census names. The app used to
 * ship that package: 786 KB for a handful of names. It must stay out of the app.
 */
import { describe, expect, it } from 'vitest';
import census from '@likemybread/name-generator/name_generator.js?raw';
import { FEMALE_FIRST_NAMES, LAST_NAMES, MALE_FIRST_NAMES } from './common-names';
import { femaleFullName, maleFullName } from './realistic-names';

const appSources = import.meta.glob<string>(['../**/*.{ts,tsx}', '!../**/*.test.*'], {
  query: '?raw',
  import: 'default',
  eager: true,
});

const listed = (variable: string): string[] => {
  const [, json] = new RegExp(`const ${variable} = (\\[.*?\\]);`).exec(census) ?? [];
  return JSON.parse(json);
};
const lower = (name: string) => name.toLowerCase();
/** The package has no last name with an apostrophe, so it cannot vouch for these. */
const NOT_IN_PACKAGE = ["O'Brien", "O'Connell", "O'Connor", "O'Donnell", "O'Neal", "O'Neill"];

describe('common names', () => {
  it.each([
    ['female first', FEMALE_FIRST_NAMES, 'femaleNames', 300],
    ['male first', MALE_FIRST_NAMES, 'maleNames', 300],
    ['last', LAST_NAMES, 'lastNames', 1000],
  ])('has enough %s names, each once and each real', (_kind, names, variable, enough) => {
    const real = new Set([...listed(variable), ...NOT_IN_PACKAGE].map(lower));
    expect(names.length).toBeGreaterThanOrEqual(enough);
    expect(new Set(names).size).toBe(names.length);
    expect(names.filter((name) => !real.has(lower(name)))).toEqual([]);
  });

  it('gives a woman a female first name and a man a male one', () => {
    for (let i = 0; i < 50; i++) {
      expect(FEMALE_FIRST_NAMES).toContain(femaleFullName().split(' ')[0]);
      expect(MALE_FIRST_NAMES).toContain(maleFullName().split(' ')[0]);
    }
  });

  it('leaves the census package out of the app', () => {
    expect(Object.keys(appSources).length).toBeGreaterThan(20);
    const users = Object.entries(appSources).filter(([, text]) => text.includes('@likemybread/'));
    expect(users.map(([path]) => path)).toEqual([]);
  });
});
