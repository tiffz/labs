import type { ParsedRhythm } from '../../shared/rhythm/types';
import type { SyllableHit } from './prosodyEngineTypes';

export const SCORE_LEFT_PAD = 16;
export const SCORE_TOP_PAD = 34;
const SCORE_RIGHT_PAD = 24;
/**
 * A right-side gutter so wrapped lines never clip against the edge (including cases where a vertical
 * scrollbar appears in the parent column).
 */
const SCORE_WRAP_SAFETY_PX = 24;
export const SCORE_LINE_GAP = 150;
/** Left plus right padding of `.words-vex-score`, which `clientWidth` includes. */
const SCORE_BOX_PADDING_X = 16;
/** Room after the last barline when one measure fills the line. */
const SCORE_FIT_RIGHT_PAD = 8;

export type LyricScoreLayout = {
  measureWidths: number[];
  /** Measure indexes on each line. */
  lines: number[][];
  totalWidth: number;
  totalHeight: number;
  zoom: number;
  /** Height on screen, with the zoom applied. */
  pixelHeight: number;
};

export function computeMaxLineWidth(
  containerPixelWidth: number,
  zoomLevel: number,
  leftPad: number,
  rightPad: number,
  wrapSafetyPx: number
): number {
  const availableWidth = (containerPixelWidth || 960) / zoomLevel;
  return Math.max(180, availableWidth - leftPad - rightPad - wrapSafetyPx);
}

export function wrapMeasureIndexes(
  measureWidths: number[],
  maxLineWidth: number
): number[][] {
  const lines: number[][] = [];
  let currentLine: number[] = [];
  let currentWidth = 0;

  measureWidths.forEach((width, measureIndex) => {
    if (currentLine.length > 0 && currentWidth + width > maxLineWidth) {
      lines.push(currentLine);
      currentLine = [measureIndex];
      currentWidth = width;
    } else {
      currentLine.push(measureIndex);
      currentWidth += width;
    }
  });

  if (currentLine.length > 0) lines.push(currentLine);
  return lines;
}

/**
 * Where a score's measures go and how tall it is. Kept free of VexFlow, so the page can hold a
 * score's exact space while the library downloads.
 */
export function layoutLyricScore({
  rhythm,
  hitMap,
  containerPixelWidth,
  zoomLevel,
  lineGap = SCORE_LINE_GAP,
  sectionStartMeasures,
}: {
  rhythm: ParsedRhythm;
  hitMap: ReadonlyMap<string, SyllableHit>;
  containerPixelWidth: number;
  zoomLevel: number;
  lineGap?: number;
  sectionStartMeasures?: ReadonlySet<number>;
}): LyricScoreLayout {
  const measureWidths = rhythm.measures.map((measure, measureIndex) => {
    const soundingNotes = measure.notes.filter((note) => note.sound !== 'rest').length;
    const activeSixteenths = measure.notes
      .filter((note) => note.sound !== 'rest')
      .reduce((sum, note) => sum + note.durationInSixteenths, 0);
    const totalSixteenths = Math.max(
      1,
      measure.notes.reduce((sum, note) => sum + note.durationInSixteenths, 0)
    );
    const density = activeSixteenths / totalSixteenths;
    const lyricDensity = measure.notes.reduce((sum, note, noteIndex) => {
      if (note.sound === 'rest') return sum;
      const hit = hitMap.get(`${measureIndex}-${noteIndex}`);
      if (!hit) return sum;
      // Word starts need extra breathing room to avoid crammed lyric clusters.
      const wordStartWeight = hit.syllableIndex === 0 ? 3 : 0;
      return sum + hit.syllable.length + wordStartWeight;
    }, 0);
    const baseWidth =
      112 + soundingNotes * 16 + Math.round(density * 38) + Math.round(lyricDensity * 2.4);
    const withTimeSigOffset = measureIndex === 0 ? baseWidth + 26 : baseWidth;
    const withSectionGap =
      sectionStartMeasures?.has(measureIndex) && measureIndex > 0
        ? withTimeSigOffset + 24
        : withTimeSigOffset;
    return Math.max(148, Math.min(336, withSectionGap));
  });
  // One measure can be wider than a phone. Shrink the score until its widest measure fits, so 100%
  // never cuts notes off; zooming in from there scrolls sideways.
  const widestMeasure = Math.max(0, ...measureWidths);
  const narrowestDrawing = SCORE_LEFT_PAD + widestMeasure + SCORE_FIT_RIGHT_PAD;
  const roomForDrawing = (containerPixelWidth || 960) - SCORE_BOX_PADDING_X;
  const fit = Math.min(1, roomForDrawing / narrowestDrawing);
  const zoom = Math.max(0.75, Math.min(1.75, zoomLevel)) * fit;
  const maxLineWidth = computeMaxLineWidth(
    containerPixelWidth,
    zoom,
    SCORE_LEFT_PAD,
    SCORE_RIGHT_PAD,
    SCORE_WRAP_SAFETY_PX
  );
  const lines = wrapMeasureIndexes(measureWidths, maxLineWidth);
  const totalHeight = Math.max(180, SCORE_TOP_PAD + lines.length * lineGap + 28);
  return {
    measureWidths,
    lines,
    totalWidth: Math.max(narrowestDrawing, SCORE_LEFT_PAD + maxLineWidth + SCORE_RIGHT_PAD),
    totalHeight,
    zoom,
    pixelHeight: Math.round(totalHeight * zoom),
  };
}
