/**
 * Does the grid hold up on music it has not heard?
 *
 * Fit a silent grid to the earlier part of what was heard, then count how hard the music hits on it
 * in the last 10 seconds. A grid scored on the music it was fitted to flatters itself: on recorded
 * songs, wrong tempos scored 4 to 5 times chance there and 1.2 on the next 10 s.
 *
 * Cannot tell: half from double tempo, which beat is 1, or a constant delay in the capture.
 */
import { fitGridToHits, type StanzaHeardOnsets } from './stanzaListenBeats';
import type { StanzaBeatGrid } from './stanzaBeatFixes';

/** Music kept back to score the grid on. */
export const HELD_OUT_SEC = 10;
const TRAIN_SEC = 20;
const REFIT_SEC = 30;
/** Hits on the grid over the average anywhere. 1 is chance. Chosen on 12 songs: re-derive on more. */
const PASS_SCORE = 2;
const AGREE_SHARE = 0.015;
const SLOWEST_BPM = 65;
/**
 * Songs made to a click sit on a whole tempo, and 30 s of listening reads one up to 0.06 off. On 31
 * full songs, taking the whole number cut the click's mean error at the end from 55 ms to 29.
 */
const WHOLE_BPM_REACH = 0.06;
/** Half a beat over must hit this much harder before the grid moves there. */
const SHIFT_WHEN = 1.25;
/** Hits half a beat over nearly as hard as these: only a listener can say which is the beat. */
const EITHER_WHEN = 0.8;

export interface StanzaBeatVerdict extends StanzaBeatGrid {
  /** It predicted music it had not heard, and a fresh search found the same tempo. */
  sure: boolean;
  /** Hits on the grid over chance, on the held-out seconds. */
  score: number;
  /** The beat may be half a beat over. */
  maybeBetween: boolean;
}

function slice(
  o: StanzaHeardOnsets,
  fromSec: number,
  toSec: number
): StanzaHeardOnsets {
  const i = Math.max(0, Math.round((fromSec - o.startSec) / o.hopSec));
  const j = Math.max(i, Math.round((toSec - o.startSec) / o.hopSec));
  return {
    values: o.values.subarray(i, j),
    hopSec: o.hopSec,
    startSec: o.startSec + i * o.hopSec,
  };
}

function onGrid(o: StanzaHeardOnsets, anchor: number, period: number): number {
  const { values, hopSec, startSec } = o;
  let sum = 0;
  let n = 0;
  for (let k = Math.ceil((startSec - anchor) / period); ; k += 1) {
    const i = Math.round((anchor + k * period - startSec) / hopSec);
    if (i >= values.length - 1) break;
    if (i < 1) continue;
    sum += values[i]! + 0.5 * (values[i - 1]! + values[i + 1]!);
    n += 1;
  }
  return n > 0 ? sum / n : 0;
}

/** What `onGrid` gives a grid placed at random. */
function chance(o: StanzaHeardOnsets): number {
  let sum = 0;
  for (const v of o.values) sum += v;
  return o.values.length > 0 ? (2 * sum) / o.values.length : 0;
}

/** Hits on the grid over chance, allowing 20 ms either way. */
function score(o: StanzaHeardOnsets, grid: StanzaBeatGrid): number {
  const base = chance(o);
  if (!(base > 0)) return 0;
  let best = 0;
  for (let k = -4; k <= 4; k += 1)
    best = Math.max(best, onGrid(o, grid.anchorSec + k * 0.005, 60 / grid.bpm));
  return best / base;
}

/** The whole tempo this one is a slight misreading of, or the tempo itself. */
export function settleTempo(bpm: number): number {
  const whole = Math.round(bpm);
  return Math.abs(bpm - whole) <= WHOLE_BPM_REACH ? whole : bpm;
}

const halfBeatOver = (g: StanzaBeatGrid): StanzaBeatGrid => ({
  ...g,
  anchorSec: g.anchorSec + 30 / g.bpm,
});
const shiftRatio = (o: StanzaHeardOnsets, g: StanzaBeatGrid) => {
  const here = score(o, g);
  return here > 0 ? score(o, halfBeatOver(g)) / here : 0;
};

/** The tempo the hits themselves suggest, with no help from the detector. */
export function searchTempo(o: StanzaHeardOnsets): StanzaBeatGrid | null {
  const base = chance(o);
  if (!(base > 0)) return null;
  const lengthSec = o.values.length * o.hopSec;
  let best = { z: 0, bpm: 0, anchorSec: 0 };
  for (let bpm = 70; bpm <= 180; bpm *= 1 + (0.012 / lengthSec) * (bpm / 60)) {
    const period = 60 / bpm;
    const beats = lengthSec / period;
    for (let t = 0; t < period; t += o.hopSec) {
      const hit = onGrid(o, o.startSec + t, period) / base;
      // More beats make the same average harder to reach by luck.
      const z = (hit - 1) * Math.sqrt(beats);
      if (z > best.z) best = { z, bpm, anchorSec: o.startSec + t };
    }
  }
  return best.z > 0 ? { bpm: best.bpm, anchorSec: best.anchorSec } : null;
}

const sameTempo = (a: number, b: number, share: number) =>
  [0.5, 1, 2].some((k) => Math.abs((a * k) / b - 1) <= share);

/** The part of what was heard that the detector may see; the rest is kept back. */
export function trainingSpan(startSec: number, endSec: number) {
  const to = endSec - HELD_OUT_SEC;
  return { from: Math.max(startSec, to - TRAIN_SEC), to };
}

/** `detected` must come from the training span only. */
export function judgeBeat(
  heard: StanzaHeardOnsets,
  detected: StanzaBeatGrid | null
): StanzaBeatVerdict | null {
  const end = heard.startSec + heard.values.length * heard.hopSec;
  const { from, to } = trainingSpan(heard.startSec, end);
  if (to - from < HELD_OUT_SEC - 1) return null;
  const train = slice(heard, from, to);
  const heldOut = slice(heard, to, end);

  const starts = detected ? [detected] : [];
  const searched = searchTempo(train);
  if (searched && !(detected && sameTempo(searched.bpm, detected.bpm, 0.02)))
    starts.push(searched);

  let best: { grid: StanzaBeatGrid; score: number } | null = null;
  for (const start of starts) {
    let grid: StanzaBeatGrid = fitGridToHits(train, start.anchorSec, start.bpm);
    if (shiftRatio(train, grid) > SHIFT_WHEN) grid = halfBeatOver(grid);
    const s = score(heldOut, grid);
    if (!best || s > best.score) best = { grid, score: s };
  }
  if (!best) return null;

  const recent = searchTempo(slice(heard, end - TRAIN_SEC, end));
  const agrees =
    recent != null && sameTempo(recent.bpm, best.grid.bpm, AGREE_SHARE);
  const last = slice(heard, end - REFIT_SEC, end);
  // Below this the detector has nearly always counted every other beat.
  const bpm = best.grid.bpm < SLOWEST_BPM ? best.grid.bpm * 2 : best.grid.bpm;
  const final = fitGridToHits(last, best.grid.anchorSec, bpm);
  return {
    // The anchor is mid-listen, so a changed tempo moves both ends as little as it can.
    ...final,
    bpm: settleTempo(final.bpm),
    sure: best.score >= PASS_SCORE && agrees,
    score: best.score,
    maybeBetween: shiftRatio(last, final) > EITHER_WHEN,
  };
}
