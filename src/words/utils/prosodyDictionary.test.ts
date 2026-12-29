/**
 * The dictionary loads behind the app, so two things must hold: a song's rhythm is the one Words has
 * always given it, and nothing generates a rhythm from words the engine does not know yet.
 *
 * `goldenRhythms.json` was recorded at 6882bbf0, when the app still waited for the dictionary before
 * it started. Shared links hold lyrics, not rhythms, so a change to these numbers rewrites people's
 * songs. Do not re-record it to make a test pass.
 */
import { dictionary } from 'cmu-pronouncing-dictionary';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import stressDictionaryText from '../data/stressDictionary.txt?raw';
import golden from '../test/goldenRhythms.json';
import type { WordRhythmResult } from './prosodyEngine';
import { readStressDictionary } from './stressDictionary';

const DICTIONARY_FILE = '../data/stressDictionary.txt?raw';

/** The app as a new visitor's browser has it: evaluated before the dictionary arrives. */
async function freshWords() {
  vi.resetModules();
  const [loader, engine, defaults, plans, derived] = await Promise.all([
    import('./prosodyDictionary'),
    import('./prosodyEngine'),
    import('./wordsAppDefaults'),
    import('./wordsSectionPlans'),
    import('./wordsSongDerived'),
  ]);
  return { ...loader, ...engine, ...defaults, ...plans, ...derived };
}
type Words = Awaited<ReturnType<typeof freshWords>>;

const describeWords = (analyses: WordRhythmResult['analyses']) =>
  analyses.map((a) => `${a.syllables.join('-')}:${a.stressPattern.join('')}:${a.source}`).join(' ');

/** The digits that end a pronunciation's vowels. A word with no vowel sound ("hmm") is one unstressed syllable. */
const stressIn = (pronunciation: string) =>
  pronunciation
    .split(' ')
    .flatMap((sound) => /\d$/.exec(sound) ?? [])
    .join('') || '0';

const meterOf = (name: string) => {
  const [numerator, denominator] = name.split('/').map(Number);
  return { numerator, denominator };
};

function defaultSongRhythms(words: Words) {
  return Object.fromEntries(
    Object.keys(golden.defaultSong).map((name) => {
      const meter = meterOf(name);
      const sixteenths = Math.round((meter.numerator * 16) / meter.denominator);
      const sections = words.buildEffectiveSections(words.DEFAULT_SECTIONS);
      const song = words.mergeSectionRenderResults(
        words.buildSectionRenderPlans(
          sections,
          words.buildSectionProgressions(sections, words.DEFAULT_SONG_KEY),
          words.APP_DEFAULT_GENERATION_SETTINGS,
          meter,
          '_'.repeat(sixteenths)
        ),
        sixteenths
      );
      return [name, { notation: song.notation, stress: describeWords(song.analyses) }];
    })
  );
}

const SETTINGS = {
  default: {},
  loose: {
    freestyle: true,
    freestyleStrength: 80,
    fillRests: true,
    subdivideNotes: true,
    landingNote: 'half',
  },
} as const;

function lyricRhythms(words: Words, text: string, cases: string[]) {
  const generate = (name: string) => {
    const [meter, settings, , seed] = name.split(' ');
    return words.generateWordRhythm(text, {
      strictDictionaryMode: false,
      timeSignature: meterOf(meter),
      rhythmVariationSeed: Number(seed),
      soundVariationSeed: Number(seed),
      generationSettings: {
        ...words.APP_DEFAULT_GENERATION_SETTINGS,
        ...SETTINGS[settings as keyof typeof SETTINGS],
      },
    });
  };
  return {
    text,
    rhythms: Object.fromEntries(cases.map((name) => [name, generate(name).notation])),
    stress: describeWords(generate('4/4 default seed 0').analyses),
  };
}

describe('before the dictionary arrives', () => {
  it('gives the default song its final rhythm, in every meter', async () => {
    const words = await freshWords();
    expect(words.getProsodyDictionaryStatus()).toBe('loading');
    expect(defaultSongRhythms(words)).toEqual(golden.defaultSong);
    for (const section of words.DEFAULT_SECTIONS) {
      expect(words.lyricsAwaitDictionary(section.lyrics)).toBe(false);
    }
  });

  it('says a lyric must wait when any word of it is not known yet', async () => {
    const words = await freshWords();
    for (const [name, { text }] of Object.entries(golden.lyrics)) {
      expect(words.lyricsAwaitDictionary(text), name).toBe(name !== 'empty');
    }
    expect(words.lyricsAwaitDictionary('Sunrise on the sea, 4 trees')).toBe(true);
    // A name every object has is not a word we know.
    expect(words.lyricsAwaitDictionary('constructor')).toBe(true);
  });

  it('uses the dictionary’s own entries for the default song’s words', async () => {
    const { DEFAULT_SONG_STRESS } = await import('./defaultSongStress');
    for (const [word, stress] of DEFAULT_SONG_STRESS) {
      expect(stress, word).toBe(stressIn(dictionary[word]));
    }
  });
});

describe('the dictionary the app downloads', () => {
  it('has the stress of every word a lyric can look up in the CMU dictionary, and no other word', () => {
    const wanted = Object.entries(dictionary).filter(([word]) => /^[a-z']+$/.test(word));
    expect(wanted.length).toBeGreaterThan(120_000);
    const stressByWord = readStressDictionary(stressDictionaryText);
    // Compared by hand: a failed `toEqual` would print the whole dictionary.
    const wrong = wanted.filter(([word, sounds]) => stressByWord.get(word) !== stressIn(sounds));
    expect(wrong.slice(0, 10)).toEqual([]);
    expect(stressByWord.size).toBe(wanted.length);
  });

  it('leaves out no word whose only entry is an alternate one', () => {
    const alternates = Object.keys(dictionary).filter((word) => /^[a-z']+\(\d+\)$/.test(word));
    expect(alternates.length).toBeGreaterThan(9_000);
    const only = alternates.filter((word) => !Object.hasOwn(dictionary, word.replace(/\(.*/, '')));
    expect(only).toEqual([]);
  });
});

describe('once the dictionary is in', () => {
  it('gives every lyric the rhythm it had before the dictionary was deferred', async () => {
    const words = await freshWords();
    await words.loadProsodyDictionary();
    expect(words.getProsodyDictionaryStatus()).toBe('ready');
    expect(defaultSongRhythms(words)).toEqual(golden.defaultSong);
    for (const [name, recorded] of Object.entries(golden.lyrics)) {
      expect(lyricRhythms(words, recorded.text, Object.keys(recorded.rhythms)), name).toEqual(recorded);
      expect(words.lyricsAwaitDictionary(recorded.text), name).toBe(false);
    }
  });
});

describe('when the download fails', () => {
  beforeEach(() => {
    vi.doMock(DICTIONARY_FILE, () => {
      throw new Error('offline');
    });
  });
  afterEach(() => {
    vi.doUnmock(DICTIONARY_FILE);
  });

  it('says so, keeps lyrics waiting, and loads on a later try', async () => {
    const words = await freshWords();
    const seen: string[] = [];
    words.subscribeToProsodyDictionary(() => seen.push(words.getProsodyDictionaryStatus()));

    await words.loadProsodyDictionary();
    expect(words.getProsodyDictionaryStatus()).toBe('failed');
    expect(words.lyricsAwaitDictionary('Tomorrow the guitar')).toBe(true);

    vi.doUnmock(DICTIONARY_FILE);
    await words.loadProsodyDictionary();
    expect(words.lyricsAwaitDictionary('Tomorrow the guitar')).toBe(false);
    expect(seen).toEqual(['failed', 'loading', 'ready']);
  });
});
