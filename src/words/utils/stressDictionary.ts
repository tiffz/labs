/**
 * Reads `../data/stressDictionary.txt`, which `scripts/generate-words-stress-dictionary.mjs` writes
 * from the CMU pronouncing dictionary (license in THIRD_PARTY_NOTICES.md).
 *
 * Each line is one stress pattern and its words in order, for example `10AabbeyDotCscess`. The digits
 * are the stress of each syllable: 0 none, 1 main, 2 second. Each capital starts a word and says how
 * many letters it takes from the word before: A none, B one, and so on. So that line holds "abbey",
 * "abbot" and "abscess".
 */
export type StressDictionary = ReadonlyMap<string, string>;

const FIRST_CAPITAL = 'A'.charCodeAt(0);

export function readStressDictionary(text: string): StressDictionary {
  const stressByWord = new Map<string, string>();
  for (const line of text.split('\n')) {
    const stress = /^\d*/.exec(line)?.[0] ?? '';
    let word = '';
    for (const [entry] of line.matchAll(/[A-Z][a-z']*/g)) {
      word = word.slice(0, entry.charCodeAt(0) - FIRST_CAPITAL) + entry.slice(1);
      stressByWord.set(word, stress);
    }
  }
  return stressByWord;
}
