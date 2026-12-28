/**
 * Writes `src/words/data/stressDictionary.txt`: the stress of every word Words can look up, from the
 * CMU pronouncing dictionary. The app downloads this file, not the package. It is 3.5 times smaller,
 * because a rhythm needs only the stress of each syllable and never the sounds.
 *
 * Shared links hold lyrics, not rhythms, so new numbers rewrite people's songs. That is why the file
 * is in git: a package update changes nothing until someone runs this. The format is described where
 * it is read, in `src/words/utils/stressDictionary.ts`.
 *
 * Run: npm run generate:words-stress-dictionary
 */
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dictionary } from 'cmu-pronouncing-dictionary';

const OUTPUT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../src/words/data/stressDictionary.txt'
);
/** One capital letter says how many letters a word shares with the word before it. */
const MAX_SHARED = 25;

/** `S AH1 N R AY2 Z` is `12`. A word with no vowel sound, such as "hmm", is one unstressed syllable. */
const stressOf = (pronunciation) => pronunciation.replace(/\D/g, '') || '0';

const wordsByStress = new Map();
// Words asks only for lowercase letters and apostrophes, and only for a word's first pronunciation.
for (const word of Object.keys(dictionary).filter((key) => /^[a-z']+$/.test(key)).sort()) {
  const stress = stressOf(dictionary[word]);
  if (!wordsByStress.has(stress)) wordsByStress.set(stress, []);
  wordsByStress.get(stress).push(word);
}

function sharedLetters(a, b) {
  let count = 0;
  while (count < MAX_SHARED && count < a.length && a[count] === b[count]) count += 1;
  return count;
}

const lines = [...wordsByStress].map(([stress, words]) => {
  const entries = words.map((word, index) => {
    const shared = index === 0 ? 0 : sharedLetters(words[index - 1], word);
    return String.fromCharCode(65 + shared) + word.slice(shared);
  });
  return stress + entries.join('');
});

writeFileSync(OUTPUT, `${lines.join('\n')}\n`);
