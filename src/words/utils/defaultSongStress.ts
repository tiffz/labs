import type { StressDictionary } from './stressDictionary';

/**
 * The dictionary's entry for each word of the default song (`DEFAULT_SECTIONS`), so a first visit
 * draws its score before the full dictionary arrives. `prosodyDictionary.test.ts` fails when an
 * entry differs from the dictionary or a default lyric gains a word that is not here.
 */
export const DEFAULT_SONG_STRESS: StressDictionary = new Map([
  ['and', '0'],
  ['burning', '10'],
  ['by', '1'],
  ['can', '1'],
  ['come', '1'],
  ['dance', '1'],
  ['find', '1'],
  ['fire', '10'],
  ['me', '1'],
  ['ocean', '10'],
  ['on', '1'],
  ['palm', '1'],
  ['sea', '1'],
  ['shoreline', '12'],
  ['so', '1'],
  ['sunrise', '12'],
  ['the', '0'],
  ['through', '1'],
  ['trees', '1'],
  ['wind', '1'],
  ['with', '1'],
  ['you', '1'],
]);
