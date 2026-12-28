import { describe, expect, it } from 'vitest';
import type { StanzaHeardOnsets } from './stanzaListenBeats';
import { judgeBeat, settleTempo } from './stanzaBeatConfidence';

const HOP = 0.01;
/** Hits at these song times over quiet noise, as `heardOnsets` files them. */
function hits(times: number[], lengthSec: number): StanzaHeardOnsets {
  const values = new Float32Array(Math.round(lengthSec / HOP));
  for (let i = 0; i < values.length; i += 1)
    values[i] = (0.05 * ((i * 7919) % 13)) / 13;
  for (const t of times) {
    const at = t / HOP;
    for (let i = Math.floor(at) - 1; i <= at + 2; i += 1)
      if (i >= 0 && i < values.length)
        values[i] = Math.max(values[i]!, 1 - Math.abs(i - at) / 2);
  }
  return { values, hopSec: HOP, startSec: 0 };
}
const steady = (bpm: number, from: number, to: number) => {
  const out: number[] = [];
  for (let t = from; t < to; t += 60 / bpm) out.push(t);
  return out;
};

describe('judgeBeat', () => {
  it('is sure of a steady song, and finds its tempo', () => {
    const v = judgeBeat(hits(steady(113.4, 0.3, 30), 30), {
      bpm: 113,
      anchorSec: 0.31,
    });
    expect(v?.sure).toBe(true);
    expect(v!.bpm).toBeCloseTo(113.4, 1);
  });

  it('is not sure when the beat it learned stops holding', () => {
    // Steady while it learns, then hits that follow no tempo.
    let t = 20.13;
    const loose: number[] = [];
    for (let k = 0; t < 30; k += 1) {
      loose.push(t);
      t += 0.29 + ((k * 37) % 23) / 50;
    }
    const v = judgeBeat(hits([...steady(113.4, 0.3, 20), ...loose], 30), {
      bpm: 113.4,
      anchorSec: 0.3,
    });
    expect(v?.sure).toBe(false);
  });

  it('takes a whole tempo it only just misread, and leaves real decimals alone', () => {
    expect(settleTempo(99.97)).toBe(100);
    expect(settleTempo(113.63)).toBe(113.63);
    expect(settleTempo(94.1)).toBe(94.1);
  });
});
