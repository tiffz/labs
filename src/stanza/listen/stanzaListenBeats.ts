import { onsetEnvelope } from '../utils/stanzaBeatLane';
import type { StanzaHeardAudio } from './stanzaTabListen';

/** How hard the music hits over time, filed by song time. */
export interface StanzaHeardOnsets {
  values: Float32Array;
  hopSec: number;
  /** Song time of `values[0]`. */
  startSec: number;
}

/** The detector is within this of the beat; farther would jump to a neighbouring hit. */
const GRID_REACH_SEC = 0.1;
/** A person's tap lands within this of the beat they meant. */
const TAP_REACH_SEC = 0.12;
const STEP_SEC = 0.005;

export function heardOnsets(heard: StanzaHeardAudio): StanzaHeardOnsets {
  return {
    ...onsetEnvelope(heard.samples, heard.sampleRate),
    startSec: heard.startSec,
  };
}

/** Mean hit strength on every beat of the grid through `anchorSec`. */
function gridStrength(
  onsets: StanzaHeardOnsets,
  anchorSec: number,
  period: number
): number {
  const { values, hopSec, startSec } = onsets;
  let sum = 0;
  let n = 0;
  for (let k = Math.ceil((startSec - anchorSec) / period); ; k += 1) {
    const i = Math.round((anchorSec + k * period - startSec) / hopSec);
    if (i >= values.length - 1) break;
    if (i < 1) continue;
    sum += values[i]! + 0.5 * (values[i - 1]! + values[i + 1]!);
    n += 1;
  }
  return n > 0 ? sum / n : 0;
}

/** The offset within `reachSec` that puts the grid through `anchorSec` on the hardest hits. */
function bestShift(
  onsets: StanzaHeardOnsets,
  anchorSec: number,
  period: number,
  reachSec: number
): { shift: number; strength: number } {
  let best = { shift: 0, strength: gridStrength(onsets, anchorSec, period) };
  const steps = Math.round(reachSec / STEP_SEC);
  for (let s = -steps; s <= steps; s += 1) {
    const strength = gridStrength(onsets, anchorSec + s * STEP_SEC, period);
    if (strength > best.strength + 1e-9)
      best = { shift: s * STEP_SEC, strength };
  }
  return best;
}

/** The detector's tempo is within this share of the true one on a steady song. */
const TEMPO_REACH = 0.012;
/** Tempo step: this much drift from one end of what was heard to the other. */
const TEMPO_STEP_DRIFT_SEC = 0.01;

/**
 * Fit tempo and beat position together, on the hits themselves. The detector alone is a few tenths
 * of a BPM off after 20 s, which walks the click off the music. Measured on 12 YouTube songs, 35 s
 * in: 40 s heard put the click within 15 ms on 11, and 20 s heard within 15 ms on 7.
 */
export function fitGridToHits(
  onsets: StanzaHeardOnsets,
  anchorSec: number,
  bpm: number
): { bpm: number; anchorSec: number } {
  const lengthSec = onsets.values.length * onsets.hopSec;
  const period = 60 / bpm;
  // Turn the tempo about the middle, so changing it does not also move every beat.
  const middle = onsets.startSec + lengthSec / 2;
  const pivot = anchorSec + Math.round((middle - anchorSec) / period) * period;
  const steps = Math.ceil((TEMPO_REACH * lengthSec) / TEMPO_STEP_DRIFT_SEC);
  let best = { bpm, ...bestShift(onsets, pivot, period, GRID_REACH_SEC) };
  for (let s = -steps; s <= steps; s += 1) {
    const tryBpm = bpm * (1 + (s / Math.max(1, steps)) * TEMPO_REACH);
    const fit = bestShift(onsets, pivot, 60 / tryBpm, GRID_REACH_SEC);
    if (fit.strength > best.strength + 1e-9) best = { bpm: tryBpm, ...fit };
  }
  return { bpm: best.bpm, anchorSec: pivot + best.shift };
}

/** Move a "Beat 1 here" press onto the hit the user meant. */
export function alignTapToHits(
  onsets: StanzaHeardOnsets,
  tapSec: number,
  bpm: number
): number {
  const period = 60 / bpm;
  const reach = Math.min(TAP_REACH_SEC, period / 4);
  return tapSec + bestShift(onsets, tapSec, period, reach).shift;
}

/** The beat lane draws from song time 0; pad what was not heard. */
export function onsetsFromSongStart(onsets: StanzaHeardOnsets): {
  values: Float32Array;
  hopSec: number;
} {
  const lead = Math.max(0, Math.round(onsets.startSec / onsets.hopSec));
  const values = new Float32Array(lead + onsets.values.length);
  values.set(onsets.values, lead);
  return { values, hopSec: onsets.hopSec };
}
