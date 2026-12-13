/**
 * Beat lane math — the zoomed strip under the transport that shows the metronome grid around the
 * playhead, so Beat 1 can be lined up by eye and dragged by hand.
 *
 * Why a zoomed lane: on the section timeline a 4:41 song spans ~740px, so one pixel is ~0.4s and a
 * beat is under 2px wide. A click needs Beat 1 within ~10 ms. Only a view a few bars wide gives a
 * drag that resolution.
 *
 * Everything here is pure: the component converts pixels to seconds and back, nothing else.
 */

/** Beats shown either side of the playhead. Two bars of 4/4 each way. */
export const STANZA_BEAT_LANE_HALF_SPAN_BEATS = 8;
/** One arrow-key nudge. */
export const STANZA_BEAT_LANE_NUDGE_SEC = 0.01;
export const STANZA_BEAT_LANE_BEATS_PER_BAR = 4;

export interface StanzaBeatLaneTick {
  time: number;
  /** 1-based position in the bar, counted from Beat 1. */
  beatInBar: number;
}

export function beatLaneWindow(
  playheadSec: number,
  bpm: number,
  halfSpanBeats = STANZA_BEAT_LANE_HALF_SPAN_BEATS,
): { start: number; end: number } {
  const half = (60 / bpm) * halfSpanBeats;
  return { start: playheadSec - half, end: playheadSec + half };
}

/** Grid beats inside `[start, end]`, each labelled with its place in the bar. */
export function beatLaneTicks(
  anchorSec: number,
  bpm: number,
  start: number,
  end: number,
  beatsPerBar = STANZA_BEAT_LANE_BEATS_PER_BAR,
): StanzaBeatLaneTick[] {
  const period = 60 / bpm;
  if (!(period > 0) || !(end > start)) return [];
  const ticks: StanzaBeatLaneTick[] = [];
  for (let k = Math.ceil((start - anchorSec) / period); ; k += 1) {
    const time = anchorSec + k * period;
    if (time > end) break;
    ticks.push({ time, beatInBar: (((k % beatsPerBar) + beatsPerBar) % beatsPerBar) + 1 });
  }
  return ticks;
}

/**
 * Express an anchor as the FIRST Beat 1 at or after `scopeStart`, keeping its bar phase. The rail
 * shows Beat 1 as milliseconds from the track (or section) start, so a drag that moves the grid
 * by a few beats must still read as "the first downbeat", not a time halfway through the song.
 */
export function normalizeBeatOneAnchor(
  anchorSec: number,
  bpm: number,
  scopeStart: number,
  beatsPerBar = STANZA_BEAT_LANE_BEATS_PER_BAR,
): number {
  const bar = (60 / bpm) * beatsPerBar;
  if (!(bar > 0) || !Number.isFinite(anchorSec)) return anchorSec;
  const bars = Math.ceil((scopeStart - anchorSec) / bar - 1e-9);
  return anchorSec + bars * bar;
}

/** Anchor after dragging the grid by `deltaSec` (positive = later). */
export function shiftBeatOneAnchor(anchorSec: number, deltaSec: number, bpm: number, scopeStart: number): number {
  return normalizeBeatOneAnchor(anchorSec + deltaSec, bpm, scopeStart);
}

/** "Beat 1 here": put a downbeat exactly on `timeSec`. */
export function beatOneAnchorAt(timeSec: number, bpm: number, scopeStart: number): number {
  return normalizeBeatOneAnchor(timeSec, bpm, scopeStart);
}

/** Map a time in the lane window to a 0..1 fraction of its width. */
export function beatLaneFraction(timeSec: number, window: { start: number; end: number }): number {
  return (timeSec - window.start) / (window.end - window.start);
}

function percentile(values: Float32Array, q: number): number {
  const nonzero = values.filter((v) => v > 0).sort();
  if (nonzero.length === 0) return 0;
  return nonzero[Math.min(nonzero.length - 1, Math.floor(q * nonzero.length))]!;
}

/**
 * Onset envelope for drawing: positive energy rise per hop, scaled so ordinary beats stand tall.
 * Rises, not raw loudness, because a kick or clap shows as a sharp spike while a sustained pad
 * does not — the spikes are what a beat should sit on.
 */
export function onsetEnvelope(samples: Float32Array, sampleRate: number, hopSec = 0.01): {
  values: Float32Array;
  hopSec: number;
} {
  const hop = Math.max(1, Math.round(sampleRate * hopSec));
  const frames = Math.floor(samples.length / hop);
  const energy = new Float32Array(frames);
  for (let f = 0; f < frames; f += 1) {
    let sum = 0;
    const base = f * hop;
    for (let i = 0; i < hop; i += 2) {
      const s = samples[base + i]!;
      sum += s * s;
    }
    energy[f] = Math.log1p(1000 * sum);
  }
  const values = new Float32Array(frames);
  for (let f = 1; f < frames; f += 1) values[f] = Math.max(0, energy[f]! - energy[f - 1]!);
  // Scale to the 99th percentile, not the maximum: a handful of huge transients would otherwise
  // flatten every ordinary beat to a sliver. Anything louder is clipped to full height.
  const ref = percentile(values, 0.99);
  if (ref > 0) for (let f = 0; f < frames; f += 1) values[f] = Math.min(1, values[f]! / ref);
  return { values, hopSec: hop / sampleRate };
}

/** Beats either side of the playhead folded into the phase meter. */
export const STANZA_BEAT_PHASE_FOLD_BEATS = 16;

/**
 * Fold the onsets around the playhead onto one beat: where the music's hits land relative to the
 * click. Frame by frame, a busy mix hides the beat (on a real pop track only a third of strong
 * onsets fall on one); folded over ±16 beats the true beat stands out ~3x, and its peak sits on
 * the click when the grid is in phase.
 *
 * `bins[bins.length / 2]` is centred on the click; earlier bins are before it.
 * `peakOffsetSec` is `null` when there is nothing to fold — not 0, which would read as "in phase".
 */
export function beatPhaseFold(
  env: { values: Float32Array; hopSec: number },
  anchorSec: number,
  bpm: number,
  centerSec: number,
  beatsEachSide = STANZA_BEAT_PHASE_FOLD_BEATS,
  binCount = 32,
): { bins: Float32Array; peakOffsetSec: number | null } {
  const period = 60 / bpm;
  const bins = new Float32Array(binCount);
  if (!(period > 0)) return { bins, peakOffsetSec: null };
  const first = Math.max(0, Math.floor((centerSec - beatsEachSide * period) / env.hopSec));
  const last = Math.min(env.values.length - 1, Math.ceil((centerSec + beatsEachSide * period) / env.hopSec));
  let total = 0;
  for (let f = first; f <= last; f += 1) {
    const v = env.values[f]!;
    if (v <= 0) continue;
    const phase = ((((f * env.hopSec - anchorSec) / period + 0.5) % 1) + 1) % 1; // 0.5 = on the click
    bins[Math.min(binCount - 1, Math.floor(phase * binCount))]! += v;
    total += v;
  }
  if (!(total > 0)) return { bins, peakOffsetSec: null };
  let peak = 0;
  for (let i = 1; i < binCount; i += 1) if (bins[i]! > bins[peak]!) peak = i;
  const max = bins[peak]!;
  for (let i = 0; i < binCount; i += 1) bins[i] = bins[i]! / max;
  return { bins, peakOffsetSec: ((peak + 0.5) / binCount - 0.5) * period };
}
