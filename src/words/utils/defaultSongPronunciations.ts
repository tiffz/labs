/**
 * The dictionary's entry for each word of the default song (`DEFAULT_SECTIONS`), so a first visit
 * draws its score before the full dictionary arrives. `prosodyDictionary.test.ts` fails when an
 * entry differs from the dictionary or a default lyric gains a word that is not here.
 */
export const DEFAULT_SONG_PRONUNCIATIONS: Readonly<Record<string, string>> = {
  and: 'AH0 N D',
  burning: 'B ER1 N IH0 NG',
  by: 'B AY1',
  can: 'K AE1 N',
  come: 'K AH1 M',
  dance: 'D AE1 N S',
  find: 'F AY1 N D',
  fire: 'F AY1 ER0',
  me: 'M IY1',
  ocean: 'OW1 SH AH0 N',
  on: 'AA1 N',
  palm: 'P AA1 M',
  sea: 'S IY1',
  shoreline: 'SH AO1 R L AY2 N',
  so: 'S OW1',
  sunrise: 'S AH1 N R AY2 Z',
  the: 'DH AH0',
  through: 'TH R UW1',
  trees: 'T R IY1 Z',
  wind: 'W AY1 N D',
  with: 'W IH1 DH',
  you: 'Y UW1',
};
