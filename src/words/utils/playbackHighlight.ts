import type { ParsedRhythm } from '../../shared/rhythm/types';
import {
  paintSvgDescendants,
  setSvgElementColor,
} from '../../shared/notation/playbackSvgHighlight';

export type PlaybackNotePointer = { measureIndex: number; noteIndex: number } | null;
export type PlaybackBeatPointer = {
  measureIndex: number;
  positionInSixteenths: number;
  isDownbeat: boolean;
} | null;

/** Where playback is in one section's score. */
export type PlaybackPosition = {
  currentNote: PlaybackNotePointer;
  currentMetronomeBeat: PlaybackBeatPointer;
  activeChordMeasure: number | null;
};

type ChordSystemEntry = {
  element: SVGElement;
  measureIndex: number;
  start: number;
  end: number;
};

/** The marks of one drawn score that playback lights. A redraw replaces them all. */
export type ScoreMarks = {
  /** By `measure-note`. */
  notes: Map<string, SVGElement>;
  symbols: Map<string, SVGGElement>;
  syllables: Map<string, SVGTextElement>;
  /** By `measure-sixteenth`. */
  metronomeDots: Map<string, SVGCircleElement>;
  /** By measure. */
  chordLabels: Map<number, SVGTextElement>;
  chordSystemNotes: Map<string, ChordSystemEntry>;
};

type LitMark = { mark: SVGElement; putBack: () => void };

/** What is lit now. */
export type LitMarks = {
  note: LitMark | null;
  metronomeDot: LitMark | null;
  chordLabel: LitMark | null;
};

export const NOTHING_LIT: Readonly<LitMarks> = { note: null, metronomeDot: null, chordLabel: null };

const LIT = '#ef4444';
const CHORD_NOTE_INK = '#1f2937';
const PAINTED_ATTRIBUTES = ['fill', 'stroke', 'stroke-width', 'font-weight', 'style'];

/** Remember how `marks` are drawn. The result puts them back. */
function rememberInk(marks: Element[]): () => void {
  const drawn = marks
    .flatMap((mark) => [mark, ...mark.querySelectorAll('*')])
    .map((part) => ({ part, ink: PAINTED_ATTRIBUTES.map((name) => part.getAttribute(name)) }));
  return () => {
    drawn.forEach(({ part, ink }) => {
      PAINTED_ATTRIBUTES.forEach((name, i) => {
        const value = ink[i];
        if (value === null) part.removeAttribute(name);
        else part.setAttribute(name, value);
      });
    });
  };
}

/** Move a highlight to `mark`. The mark it leaves gets back the ink it was drawn with. */
function moveHighlight(
  lit: LitMark | null,
  mark: SVGElement | undefined,
  paint: (mark: SVGElement) => void,
  paintedWithIt: Array<SVGElement | undefined> = []
): LitMark | null {
  // After a redraw the same note is a new element, so it is lit again.
  if (lit?.mark === mark) return lit;
  lit?.putBack();
  if (!mark) return null;
  const putBack = rememberInk([mark, ...paintedWithIt.filter((other) => other !== undefined)]);
  paint(mark);
  return { mark, putBack };
}

function lightChordSystem(marks: ScoreMarks, position: PlaybackPosition, rhythm: ParsedRhythm) {
  if (marks.chordSystemNotes.size === 0) return;
  const { currentNote, currentMetronomeBeat } = position;
  const measureIndex = currentMetronomeBeat?.measureIndex ?? currentNote?.measureIndex ?? null;
  const positionInSixteenths =
    currentMetronomeBeat?.positionInSixteenths ??
    (currentNote
      ? (rhythm.measures[currentNote.measureIndex]?.notes ?? [])
          .slice(0, currentNote.noteIndex)
          .reduce((sum, note) => sum + note.durationInSixteenths, 0)
      : 0);
  marks.chordSystemNotes.forEach((entry) => {
    const isActive =
      entry.measureIndex === measureIndex &&
      positionInSixteenths >= entry.start &&
      positionInSixteenths < entry.end;
    const color = isActive ? LIT : CHORD_NOTE_INK;
    setSvgElementColor(entry.element, color, 'force');
    paintSvgDescendants(entry.element, color, 'path, ellipse, circle, line, polygon, rect', 'auto');
  });
}

/**
 * Light the note, beat and chord at `position`, and rest the ones before. Returns what is lit, to
 * pass in next time. Safe to call right after a redraw.
 */
export function syncPlaybackHighlight(
  lit: Readonly<LitMarks>,
  marks: ScoreMarks,
  position: PlaybackPosition,
  rhythm: ParsedRhythm
): LitMarks {
  const { currentNote, currentMetronomeBeat, activeChordMeasure } = position;
  lightChordSystem(marks, position, rhythm);

  const noteKey = currentNote ? `${currentNote.measureIndex}-${currentNote.noteIndex}` : '';
  const symbol = marks.symbols.get(noteKey);
  const syllable = marks.syllables.get(noteKey);
  const beatKey = currentMetronomeBeat
    ? `${currentMetronomeBeat.measureIndex}-${currentMetronomeBeat.positionInSixteenths}`
    : '';
  return {
    note: moveHighlight(
      lit.note,
      marks.notes.get(noteKey),
      (note) => {
        setSvgElementColor(note, LIT, 'force');
        paintSvgDescendants(note, LIT, 'path, ellipse, circle, line, polygon, rect', 'auto');
        if (symbol) paintSvgDescendants(symbol, LIT, 'path, circle', 'auto');
        if (syllable) {
          syllable.setAttribute('fill', LIT);
          syllable.style.setProperty('fill', LIT, 'important');
          syllable.setAttribute('font-weight', '900');
        }
      },
      [symbol, syllable]
    ),
    metronomeDot: moveHighlight(lit.metronomeDot, marks.metronomeDots.get(beatKey), (dot) => {
      dot.setAttribute('fill', LIT);
      dot.setAttribute('stroke', '#dc2626');
      dot.setAttribute('stroke-width', '1');
    }),
    chordLabel: moveHighlight(
      lit.chordLabel,
      activeChordMeasure === null ? undefined : marks.chordLabels.get(activeChordMeasure),
      (label) => {
        label.setAttribute('fill', LIT);
        label.setAttribute('font-weight', '900');
      }
    ),
  };
}
