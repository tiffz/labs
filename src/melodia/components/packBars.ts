import type { Tune } from '../types';

export const EDGE = 4;
export const LINE_HEIGHT = 136;
const MAX_BARS = 4;
/** Clef, 3 sharps or flats, and the time signature. */
const HEAD_WIDTH = 95;
/** Room for "sol" under every note, at the least. */
const NOTE_WIDTH = 31;
const MIN_BAR_WIDTH = 80;

export interface PackedBar {
  index: number;
  minWidth: number;
}

/** Fills each line with as many bars as fit with their syllables apart. A bar never splits. */
export function packBars(tune: Tune, width: number): PackedBar[][] {
  const room = width - 2 * EDGE - HEAD_WIDTH;
  const lines: PackedBar[][] = [[]];
  let used = 0;
  for (let index = 0; index < tune.totalBeats / tune.beatsPerBar; index += 1) {
    const from = index * tune.beatsPerBar;
    const inBar = tune.notes.filter((n) => n.startBeat >= from && n.startBeat < from + tune.beatsPerBar);
    // A pair of eighths gets less room than its count, so a bar with them asks for more.
    const crowding = inBar.some((n) => n.beats < 1) ? 1.35 : 1;
    const minWidth = Math.max(MIN_BAR_WIDTH, inBar.length * NOTE_WIDTH * crowding);
    let line = lines.at(-1)!;
    if (line.length > 0 && (used + minWidth > room || line.length === MAX_BARS)) {
      line = [];
      lines.push(line);
      used = 0;
    }
    line.push({ index, minWidth });
    used += minWidth;
  }
  return lines;
}
