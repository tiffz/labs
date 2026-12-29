/** One-press fixes for a click that does not line up. Pure: grid in, grid out. */

import { roundStanzaBpm } from '../utils/stanzaMetronome';

export interface StanzaBeatGrid {
  bpm: number;
  /** Song time of a beat. */
  anchorSec: number;
}

export type StanzaBeatFix = 'half' | 'double' | 'between' | 'early' | 'late';

export const BEAT_FIX_NUDGE_SEC = 0.02;
const MIN_BPM = 40;
const MAX_BPM = 280;

/** The beat of the grid nearest `timeSec`. */
export function nearestBeat(grid: StanzaBeatGrid, timeSec: number): number {
  const period = 60 / grid.bpm;
  return (
    grid.anchorSec + Math.round((timeSec - grid.anchorSec) / period) * period
  );
}

export function canFix(grid: StanzaBeatGrid, fix: StanzaBeatFix): boolean {
  if (fix === 'half') return grid.bpm / 2 >= MIN_BPM;
  if (fix === 'double') return grid.bpm * 2 <= MAX_BPM;
  return true;
}

/**
 * Apply `fix` as heard at `nowSec`. With `pinSec` (a spot already lined up), an early or late click
 * means the tempo is off: turn the grid about that spot instead of sliding all of it.
 */
export function applyBeatFix(
  grid: StanzaBeatGrid,
  fix: StanzaBeatFix,
  nowSec: number,
  pinSec: number | null = null
): StanzaBeatGrid {
  if (!canFix(grid, fix)) return grid;
  // Every fix but drift keeps the anchor's own beat, so a Beat 1 already set stays on its beat.
  if (fix === 'half') return { ...grid, bpm: grid.bpm / 2 };
  if (fix === 'double') return { ...grid, bpm: grid.bpm * 2 };
  if (fix === 'between')
    return { ...grid, anchorSec: grid.anchorSec + 30 / grid.bpm };
  const shift = fix === 'early' ? BEAT_FIX_NUDGE_SEC : -BEAT_FIX_NUDGE_SEC;
  const slid = { ...grid, anchorSec: grid.anchorSec + shift };
  if (pinSec == null) return slid;
  const here = nearestBeat(grid, nowSec);
  const pin = nearestBeat(grid, pinSec);
  const beats = Math.round(((here - pin) * grid.bpm) / 60);
  // Too near the pinned spot to say anything about tempo.
  if (Math.abs(beats) < 16) return slid;
  // Round first: Stanza saves hundredths, and the anchor must sit right for the tempo it saves.
  const bpm = roundStanzaBpm((60 * beats) / (here + shift - pin));
  const pinBeat = Math.round(((pin - grid.anchorSec) * grid.bpm) / 60);
  return { bpm, anchorSec: pin - (pinBeat * 60) / bpm };
}
