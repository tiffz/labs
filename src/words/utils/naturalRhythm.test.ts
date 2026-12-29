import { beforeAll, describe, expect, it } from 'vitest';
import { generateWordRhythm } from './prosodyEngine';
import { loadProsodyDictionary } from './prosodyDictionary';
import { APP_DEFAULT_GENERATION_SETTINGS, DEFAULT_SECTIONS } from './wordsAppDefaults';

const METERS = { '4/4': [4, 4], '3/4': [3, 4], '6/8': [6, 8] } as const;
type Meter = keyof typeof METERS;

function natural(lyrics: string, meter: Meter = '4/4', seed = 0) {
  const [numerator, denominator] = METERS[meter];
  return generateWordRhythm(lyrics, {
    strictDictionaryMode: false,
    timeSignature: { numerator, denominator },
    rhythmVariationSeed: seed,
    soundVariationSeed: seed,
    generationSettings: APP_DEFAULT_GENERATION_SETTINGS,
  });
}
const onsets = (lyrics: string) => natural(lyrics).hits.map((hit) => hit.startSixteenth);

beforeAll(() => loadProsodyDictionary());

describe('the Natural style', () => {
  /** How the owner claps these. The rule finds the ones it can from stress alone. */
  it.each([
    ['apple pie', [0, 2, 4]],
    ['green apple', [0, 4, 6]],
    ['watermelon seed', [0, 1, 2, 3, 4]],
    ['apricot jam', [0, 1, 2, 4]],
    ['apricot jelly', [0, 1, 2, 4, 6]],
    ['grapes on a vine', [0, 2, 3, 4]],
    ['grapes on my belly', [0, 2, 3, 4, 6]],
    ['grapefruit', [0, 4]],
    // The owner claps a triplet here. This is the nearest thing on the sixteenth grid.
    ['blueberry pie', [0, 1, 2, 4]],
  ])('claps "%s" as a person does', (phrase, expected) => {
    expect(onsets(phrase)).toEqual(expected);
  });

  /** A link holds lyrics, not a rhythm. If one of these changes, so do people's songs. */
  it.each([
    [DEFAULT_SECTIONS[0].lyrics, '4/4'],
    [DEFAULT_SECTIONS[1].lyrics, '4/4'],
    [DEFAULT_SECTIONS[1].lyrics, '3/4'],
    [DEFAULT_SECTIONS[1].lyrics, '6/8'],
    ['Tomorrow the guitar will record\n\nI would have been there for you, 25 times', '4/4'],
  ] as const)('gives a lyric the rhythm it has always had: %j in %s', (lyrics, meter) => {
    expect(natural(lyrics, meter).notation).toMatchSnapshot();
  });

  const HARD_LYRICS = [
    'antidisestablishmentarianism is internationally incomprehensible',
    'I would have been with you if it was for me and not for them',
    'the of and to in it is\n\n\nmmm hmm zzyzx brrr',
    '1,234,567 cats, 3rd time, the 90s!',
    'one',
    '',
    '...',
    'every different favorite comfortable violet hour',
  ];

  it.each(Object.keys(METERS) as Meter[])(
    'places every syllable once, in order and in whole measures, in %s',
    (meter) => {
      const [numerator, denominator] = METERS[meter];
      const measureLength = (numerator * 16) / denominator;
      for (const lyrics of HARD_LYRICS) {
        for (const seed of [0, 1, 2, 7]) {
          const result = natural(lyrics, meter, seed);
          const label = `${lyrics} seed ${seed}`;
          expect(result.hits.map((hit) => hit.syllable), label).toEqual(
            result.analyses.flatMap((analysis) => analysis.syllables)
          );
          const cells = result.notation.replaceAll('|', '');
          result.hits.forEach((hit, index) => {
            const end = hit.startSixteenth + hit.durationSixteenths;
            expect(hit.durationSixteenths, label).toBeGreaterThan(0);
            expect(end, label).toBeLessThanOrEqual(result.hits[index + 1]?.startSixteenth ?? cells.length);
            expect(cells.slice(hit.startSixteenth, end), label).toBe(
              hit.stroke + '-'.repeat(hit.durationSixteenths - 1)
            );
          });
          expect(cells.replace(/[-_]/g, '').length, label).toBe(result.hits.length);
          for (const measure of result.notation.split('|').filter(Boolean)) {
            expect(measure.length, label).toBe(measureLength);
          }
        }
      }
    }
  );

  it('starts each lyric line on a new measure', () => {
    const { hits, analyses } = natural('apple pie\ngreen apple');
    const green = analyses.findIndex((analysis) => analysis.word === 'green');
    expect(hits.find((hit) => hit.wordIndex === green)?.startSixteenth).toBe(16);
  });

  it('varies when randomized, and gives the same rhythm for the same number', () => {
    const lyrics = DEFAULT_SECTIONS[1].lyrics;
    const rhythms = [0, 1, 2, 3, 4].map((seed) => natural(lyrics, '4/4', seed).notation);
    expect(new Set(rhythms).size).toBe(rhythms.length);
    expect(natural(lyrics, '4/4', 3).notation).toBe(rhythms[3]);
  });
});
