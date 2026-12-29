import { describe, expect, it } from 'vitest';
import { renderBrightClick } from './brightClick';

const RATE = 44100;
/** Strength of one frequency in the click. */
function at(samples: Float32Array, hz: number): number {
  let re = 0;
  let im = 0;
  samples.forEach((s, i) => {
    re += s * Math.cos((2 * Math.PI * hz * i) / RATE);
    im += s * Math.sin((2 * Math.PI * hz * i) / RATE);
  });
  return Math.hypot(re, im);
}

describe('renderBrightClick', () => {
  it('sits above the band where vocals and snare hide a click', () => {
    const beat = renderBrightClick('quarter', RATE);
    expect(at(beat, 2000)).toBeGreaterThan(4 * at(beat, 1200));
  });
  it('starts at once, so it is heard on the beat', () => {
    const beat = renderBrightClick('accent', RATE);
    const first = beat.findIndex((s) => Math.abs(s) > 0.5);
    expect(first / RATE).toBeLessThan(0.001);
  });
  it('peaks at 1 and ends in silence, so it neither clips nor pops', () => {
    const beat = renderBrightClick('accent', RATE);
    expect(beat.reduce((m, s) => Math.max(m, Math.abs(s)), 0)).toBeCloseTo(1, 5);
    expect(Math.abs(beat[beat.length - 1]!)).toBeLessThan(0.01);
  });
});
