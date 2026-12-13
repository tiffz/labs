import { describe, expect, it } from 'vitest';
import {
  beatLaneTicks,
  beatLaneWindow,
  beatOneAnchorAt,
  beatPhaseFold,
  normalizeBeatOneAnchor,
  onsetEnvelope,
  shiftBeatOneAnchor,
} from './stanzaBeatLane';

const BPM = 89.82;
const P = 60 / BPM;

describe('beatLaneTicks', () => {
  it('labels Beat 1 on the anchor and counts the bar from there, before and after it', () => {
    const anchor = 1.345;
    const ticks = beatLaneTicks(anchor, BPM, anchor - 2.5 * P, anchor + 4.5 * P);
    expect(ticks.map((t) => t.beatInBar)).toEqual([3, 4, 1, 2, 3, 4, 1]);
    expect(ticks[2]!.time).toBeCloseTo(anchor, 9);
    expect(ticks[6]!.time).toBeCloseTo(anchor + 4 * P, 9);
  });

  it('spans two bars either side of the playhead', () => {
    const w = beatLaneWindow(60, BPM);
    expect(beatLaneTicks(1.345, BPM, w.start, w.end)).toHaveLength(16);
  });
});

describe('Beat 1 anchor edits', () => {
  it('a drag far into the song still reads as the FIRST downbeat after the start', () => {
    // Dragging by +5 ms while 2 minutes in must not report Beat 1 at 120 s.
    const moved = shiftBeatOneAnchor(1.345 + 45 * 4 * P, 0.005, BPM, 0);
    expect(moved).toBeCloseTo(1.35, 6);
  });

  it('keeps the bar phase when wrapping past the start', () => {
    const moved = shiftBeatOneAnchor(0.2, -0.3, BPM, 0);
    expect(moved).toBeCloseTo(0.2 - 0.3 + 4 * P, 6);
    expect(moved).toBeGreaterThanOrEqual(0);
  });

  it('"Beat 1 here" puts a downbeat exactly on the playhead', () => {
    const t = 93.21;
    const anchor = beatOneAnchorAt(t, BPM, 0);
    const ticks = beatLaneTicks(anchor, BPM, t - 0.01, t + 0.01);
    expect(ticks).toHaveLength(1);
    expect(ticks[0]!.beatInBar).toBe(1);
    expect(ticks[0]!.time).toBeCloseTo(t, 6);
  });

  it('normalises relative to a section start, not the track start', () => {
    expect(normalizeBeatOneAnchor(1.345, BPM, 30)).toBeGreaterThanOrEqual(30);
    expect(normalizeBeatOneAnchor(1.345, BPM, 30)).toBeLessThan(30 + 4 * P);
  });
});

describe('onsetEnvelope', () => {
  it('spikes on clicks, not on a steady tone', () => {
    const sr = 8000;
    const s = new Float32Array(sr * 2);
    for (let i = 0; i < s.length; i += 1) s[i] = 0.05 * Math.sin(i * 0.3); // steady pad
    for (const at of [0.5, 1.0, 1.5]) {
      const i0 = Math.round(at * sr);
      for (let i = 0; i < 80; i += 1) s[i0 + i] = 0.9 * Math.exp(-i / 20); // click
    }
    const { values, hopSec } = onsetEnvelope(s, sr);
    const peaks = [...values].map((v, f) => [v, f * hopSec] as const).filter(([v]) => v > 0.5);
    expect(peaks.map(([, t]) => Math.round(t * 2) / 2)).toEqual([0.5, 1, 1.5]);
  });
});

describe('beatPhaseFold', () => {
  const hopSec = 0.005;
  function envWithHits(offsetSec: number, seconds = 60): { values: Float32Array; hopSec: number } {
    const values = new Float32Array(Math.round(seconds / hopSec));
    for (let k = 0; k * P < seconds; k += 1) {
      const f = Math.round((1.345 + k * P + offsetSec) / hopSec);
      if (f >= 0 && f < values.length) values[f] = 1;
      // Off-beat clutter at random-ish places, weaker than the beat.
      const g = Math.round((1.345 + (k + 0.37 + 0.2 * Math.sin(k)) * P) / hopSec);
      if (g >= 0 && g < values.length) values[g] = 0.6;
    }
    return { values, hopSec };
  }

  it('peaks on the click when the grid is in phase', () => {
    const { peakOffsetSec } = beatPhaseFold(envWithHits(0), 1.345, BPM, 30);
    expect(Math.abs(peakOffsetSec!)).toBeLessThan(P / 32);
  });

  it('shows the music landing LATE as a peak after the click (positive)', () => {
    const { peakOffsetSec } = beatPhaseFold(envWithHits(0.06), 1.345, BPM, 30);
    expect(peakOffsetSec!).toBeGreaterThan(0.06 - P / 32);
    expect(peakOffsetSec!).toBeLessThan(0.06 + P / 32);
  });

  it('shows the music landing EARLY as a negative peak', () => {
    const { peakOffsetSec } = beatPhaseFold(envWithHits(-0.08), 1.345, BPM, 30);
    expect(peakOffsetSec!).toBeLessThan(-0.08 + P / 32);
  });

  it('reports no peak, not "in phase", when there is nothing to fold', () => {
    const silent = { values: new Float32Array(1000), hopSec };
    expect(beatPhaseFold(silent, 1.345, BPM, 2).peakOffsetSec).toBeNull();
  });
});
