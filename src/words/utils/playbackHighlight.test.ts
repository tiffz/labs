// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  NOTHING_LIT,
  syncPlaybackHighlight,
  type LitMarks,
  type PlaybackPosition,
  type ScoreMarks,
} from './playbackHighlight';
import type { ParsedRhythm } from '../../shared/rhythm/types';

const RHYTHM: ParsedRhythm = {
  isValid: true,
  timeSignature: { numerator: 4, denominator: 4 },
  measures: [
    {
      notes: [
        { sound: 'dum', duration: 'quarter', durationInSixteenths: 4, isDotted: false },
        { sound: 'tak', duration: 'quarter', durationInSixteenths: 4, isDotted: false },
      ],
      totalDuration: 8,
    },
  ],
  measureMapping: [{ sourceMeasureIndex: 0, sourceStringIndex: 0 }],
};
const RESTING: PlaybackPosition = { currentNote: null, currentMetronomeBeat: null, activeChordMeasure: null };
const at = (noteIndex: number): PlaybackPosition => ({
  currentNote: { measureIndex: 0, noteIndex },
  currentMetronomeBeat: { measureIndex: 0, positionInSixteenths: noteIndex * 4, isDownbeat: noteIndex === 0 },
  activeChordMeasure: 0,
});

/** Two notes in the ink VexFlow and Words give them: some marks set a colour, others inherit one. */
function drawScore() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.innerHTML = [0, 1]
    .map(
      (i) => `
      <g class="note" fill="black" stroke="black"><text stroke="none">x</text><path fill="none" /></g>
      <g class="symbol"><path stroke="#1f2937" fill="none" style="stroke-linecap: round" /></g>
      <text class="syllable" fill="#111111" font-weight="700">la${i}</text>
      <circle fill="#8a97ab" stroke="none" stroke-width="0" />`
    )
    .join('')
    .concat('<text class="chord" fill="#111827" font-weight="800" style="stroke: none">C</text>');
  const byNote = <T extends SVGElement>(selector: string) =>
    new Map([...svg.querySelectorAll<T>(selector)].map((mark, i) => [`0-${i}`, mark]));
  const marks: ScoreMarks = {
    notes: byNote('.note'),
    symbols: byNote('.symbol'),
    syllables: byNote('.syllable'),
    metronomeDots: new Map([...svg.querySelectorAll('circle')].map((dot, i) => [`0-${i * 4}`, dot])),
    chordLabels: new Map([[0, svg.querySelector<SVGTextElement>('.chord')!]]),
    chordSystemNotes: new Map(),
  };
  const lit = (selector: string) =>
    [...svg.querySelectorAll(selector)].map((mark) => mark.outerHTML.includes('#ef4444'));
  return { svg, marks, lit };
}

describe('syncPlaybackHighlight', () => {
  let score: ReturnType<typeof drawScore>;
  let lit: Readonly<LitMarks>;
  const moveTo = (position: PlaybackPosition) => {
    lit = syncPlaybackHighlight(lit, score.marks, position, RHYTHM);
  };

  beforeEach(() => {
    score = drawScore();
    lit = NOTHING_LIT;
  });

  it('lights the note with its stroke and syllable, its beat, and its chord', () => {
    moveTo(at(0));
    for (const mark of ['.note', '.symbol', '.syllable', 'circle']) {
      expect(score.lit(mark), mark).toEqual([true, false]);
    }
    expect(score.lit('.chord')).toEqual([true]);
  });

  it('gives a mark back the ink it was drawn with', () => {
    const drawn = score.svg.outerHTML;
    moveTo(at(0));
    moveTo(at(1));
    for (const mark of ['.note', '.symbol', '.syllable', 'circle']) {
      expect(score.lit(mark), mark).toEqual([false, true]);
    }
    moveTo(RESTING);
    expect(score.svg.outerHTML).toBe(drawn);
  });

  it('lights the same position again on a redrawn score', () => {
    moveTo(at(1));
    const before = score.svg.outerHTML;
    score = drawScore();
    expect(score.svg.outerHTML).not.toBe(before);
    moveTo(at(1));
    expect(score.svg.outerHTML).toBe(before);
  });
});
