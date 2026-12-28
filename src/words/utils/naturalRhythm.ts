/**
 * The Natural style: strong syllables land on the beat, and weak ones share the beat before them.
 * It reads only stress. Timing measured from recorded speech was tried and did not sound better.
 */
import type { TimeSignature } from '../../shared/rhythm/types';
import type { SyllableHit, WordAnalysis } from './prosodyEngineTypes';

/** Words we say lightly inside a phrase, though the dictionary marks them as stressed. */
const LIGHT_WORDS = new Set(
  (
    'a an the and or but nor so if as than ' +
    'of to in on at by for from with into through ' +
    'i me my you your he him his she her it its we us our they them their ' +
    'am is are was were be been can could will would shall should do does did has have had ' +
    'that'
  ).split(' ')
);

/** The most syllables one beat holds. */
const MAX_PER_BEAT = 4;

/** Where 1, 2, 3 or 4 syllables fall in a beat, in sixteenths. The first choice is the plain one. */
const QUARTER_BEAT: number[][][] = [
  [[0]],
  [[0, 2], [0, 1], [0, 3]],
  [[0, 1, 2], [0, 2, 3], [0, 1, 3]],
  [[0, 1, 2, 3]],
];
const DOTTED_BEAT: number[][][] = [
  [[0]],
  [[0, 4], [0, 2], [0, 3]],
  [[0, 2, 4], [0, 3, 4], [0, 1, 4]],
  [[0, 2, 4, 5], [0, 2, 3, 4]],
];
/** "Grapes on a": a new word straight after the strong syllable leaves that syllable room. */
const QUARTER_BEAT_NEW_WORD = [0, 2, 3];

type Syllable = {
  analysis: WordAnalysis;
  wordIndex: number;
  syllableIndex: number;
  strong: boolean;
};

function readSyllables(line: WordAnalysis[], firstWordIndex: number): Syllable[] {
  const syllables: Syllable[] = [];
  line.forEach((analysis, offset) => {
    if (analysis.source === 'unresolved') return;
    const isLight = LIGHT_WORDS.has(analysis.word.toLowerCase());
    analysis.syllables.forEach((_, syllableIndex) => {
      const stress = analysis.stressPattern[syllableIndex] ?? 0;
      // "Grape-fruit" is two beats, and so is "red pom-", but "blue-ber-ry" is one.
      const halfStressCounts =
        (syllables.at(-1)?.strong ?? false) &&
        (syllableIndex === 0 || analysis.syllables.length === 2);
      syllables.push({
        analysis,
        wordIndex: firstWordIndex + offset,
        syllableIndex,
        strong: !isLight && (stress === 1 || (stress === 2 && halfStressCounts)),
      });
    });
  });
  return syllables;
}

/** Splits a beat with too many syllables, at a half-stress or a new word near its middle if it has one. */
function splitCrowdedBeat(beat: Syllable[]): Syllable[][] {
  if (beat.length <= MAX_PER_BEAT) return [beat];
  const middle = beat.length / 2;
  const cost = (index: number) => {
    const { analysis, syllableIndex } = beat[index];
    const isHalfStress = (analysis.stressPattern[syllableIndex] ?? 0) > 0;
    return Math.abs(index - middle) + (isHalfStress ? 0 : syllableIndex === 0 ? 0.5 : 2);
  };
  let splitAt = 1;
  for (let index = 2; index < beat.length; index += 1) {
    if (cost(index) < cost(splitAt)) splitAt = index;
  }
  return [...splitCrowdedBeat(beat.slice(0, splitAt)), ...splitCrowdedBeat(beat.slice(splitAt))];
}

function groupIntoBeats(syllables: Syllable[]): Syllable[][] {
  const beats: Syllable[][] = [];
  for (const syllable of syllables) {
    if (syllable.strong || beats.length === 0) beats.push([syllable]);
    else beats[beats.length - 1].push(syllable);
  }
  return beats.flatMap(splitCrowdedBeat);
}

export function buildNaturalRhythm(params: {
  /** One entry per lyric line. */
  lines: WordAnalysis[][];
  timeSignature: TimeSignature;
  /** 0 is the plain rhythm. Randomize counts up, and each number varies some beats. */
  rhythmSeed: number;
  soundSeed: number;
  random: (...seeds: number[]) => number;
}): { notation: string; hits: SyllableHit[] } {
  const { lines, timeSignature, rhythmSeed, soundSeed, random } = params;
  const measureLength = Math.round((timeSignature.numerator * 16) / timeSignature.denominator);
  const isDotted = timeSignature.denominator === 8 && timeSignature.numerator % 3 === 0;
  const beatLength = isDotted ? 6 : 4;
  const beatsPerMeasure = Math.max(1, Math.round(measureLength / beatLength));
  const cells: string[] = [];
  const hits: SyllableHit[] = [];
  let firstWordIndex = 0;

  for (const line of lines) {
    const beats = groupIntoBeats(readSyllables(line, firstWordIndex));
    firstWordIndex += line.length;

    beats.forEach((beat, beatIndex) => {
      const start = cells.length;
      const choices = (isDotted ? DOTTED_BEAT : QUARTER_BEAT)[beat.length - 1];
      const plain =
        !isDotted && beat.length === 3 && beat[1].syllableIndex === 0
          ? QUARTER_BEAT_NEW_WORD
          : choices[0];
      const varies = rhythmSeed !== 0 && random(rhythmSeed, start, 11) < 0.5;
      const offsets = varies
        ? choices[Math.floor(random(rhythmSeed, start, 23) * choices.length)]
        : plain;

      const beatInMeasure = beatIndex % beatsPerMeasure;
      const isMainBeat = beatInMeasure === 0 || beatInMeasure * 2 === beatsPerMeasure;
      const swapsStroke =
        soundSeed !== 0 && beatInMeasure !== 0 && random(soundSeed, start, 37) < 0.4;
      const beatStroke = isMainBeat !== swapsStroke ? 'D' : 'T';

      beat.forEach((syllable, index) => {
        const offset = offsets[index];
        const duration = (offsets[index + 1] ?? beatLength) - offset;
        const stroke = index === 0 ? beatStroke : 'K';
        cells.push(stroke, ...'-'.repeat(duration - 1));
        hits.push({
          word: syllable.analysis.word,
          syllable: syllable.analysis.syllables[syllable.syllableIndex],
          source: syllable.analysis.source,
          stroke,
          stress: syllable.analysis.stressPattern[syllable.syllableIndex] ?? 0,
          wordIndex: syllable.wordIndex,
          syllableIndex: syllable.syllableIndex,
          startSixteenth: start + offset,
          durationSixteenths: duration,
        });
      });
    });
    // Each line of lyrics starts a new measure.
    while (cells.length % measureLength !== 0) cells.push('_');
  }

  const measures: string[] = [];
  for (let index = 0; index < cells.length; index += measureLength) {
    measures.push(cells.slice(index, index + measureLength).join(''));
  }
  return { notation: measures.join('|'), hits };
}
