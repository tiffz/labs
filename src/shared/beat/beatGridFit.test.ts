import { describe, expect, it } from 'vitest';
import { fitSteadyBeatGrid, nearestFittedBeat } from './beatGridFit';
import realSong from './regression/baselines/steadyGridTicks.realSong89_82.json';

/** Deterministic jitter so the fixture does not share the fit's assumption of perfect ticks. */
function jitter(i: number, amp: number): number {
  return Math.sin(i * 12.9898) * amp;
}

function ticksAt(bpm: number, phase: number, from: number, to: number, jitterSec = 0): number[] {
  const p = 60 / bpm;
  const out: number[] = [];
  for (let k = Math.ceil((from - phase) / p); phase + k * p < to; k += 1) {
    out.push(phase + k * p + jitter(k, jitterSec));
  }
  return out;
}

describe('fitSteadyBeatGrid', () => {
  it('measures a real song to a hundredth of a BPM, from ticks whose own estimate was 89.79', () => {
    // Ground truth came from an energy-flux fold of the audio, independent of these ticks.
    // The old pipeline emitted 89, which drifts 0.8 beats a minute against this track.
    const fit = fitSteadyBeatGrid(realSong.ticks, 89);
    expect(fit).not.toBeNull();
    expect(fit!.bpm).toBeCloseTo(89.82, 1);
    expect(Math.abs(fit!.bpm - 89.82)).toBeLessThan(0.02);
    expect(fit!.phase).toBeGreaterThan(0);
    expect(fit!.phase).toBeLessThan(0.03);
  });

  it('holds the phase at the END of a long song, where a wrong tempo has drifted furthest', () => {
    const ticks = ticksAt(89.82, 0.25, 15, 280, 0.01);
    const fit = fitSteadyBeatGrid(ticks, 89)!;
    const p = 60 / 89.82;
    const lastTrue = 0.25 + Math.floor((280 - 0.25) / p) * p;
    expect(Math.abs(nearestFittedBeat(fit, lastTrue) - lastTrue)).toBeLessThan(0.01);
  });

  it('ignores a wandering intro and dropped beats', () => {
    const intro = [0.52, 1.1, 1.67, 2.24, 2.81, 3.38, 3.95];
    const body = ticksAt(120, 0.1, 10, 200, 0.005).filter((_, i) => i % 17 !== 5);
    const fit = fitSteadyBeatGrid([...intro, ...body], 121)!;
    expect(Math.abs(fit.bpm - 120)).toBeLessThan(0.02);
    expect(Math.abs(fit.phase - 0.1)).toBeLessThan(0.01);
  });

  it('returns null for a performance that speeds up, instead of a precise-looking average', () => {
    const ticks: number[] = [];
    let t = 1;
    for (let k = 0; k < 300; k += 1) {
      ticks.push(t);
      t += 60 / (80 + k * 0.1); // 80 -> 110 BPM
    }
    expect(fitSteadyBeatGrid(ticks, 95)).toBeNull();
  });

  it('returns null with too few ticks', () => {
    expect(fitSteadyBeatGrid([1, 1.5, 2, 2.5], 120)).toBeNull();
  });
});
