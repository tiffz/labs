import { describe, expect, it } from 'vitest';
import {
  fitGridToHits,
  alignTapToHits,
  onsetsFromSongStart,
  type StanzaHeardOnsets,
} from './stanzaListenBeats';

/** 30 s heard from song time 10, a hit on every beat at 120 BPM from 10.23 s. */
function hits(): StanzaHeardOnsets {
  const values = new Float32Array(3000);
  for (let t = 0.23; t < 29.9; t += 0.5) values[Math.round(t / 0.01)] = 1;
  return { values, hopSec: 0.01, startSec: 10 };
}
const phase = (t: number) => (((t - 10.23) % 0.5) + 0.5) % 0.5;
const offBeat = (t: number) => Math.min(phase(t), 0.5 - phase(t));

describe('placing the listened grid', () => {
  it.each([-0.08, -0.045, 0.045, 0.08])(
    'slides a grid %f s off onto the hits',
    (off) => {
      expect(
        offBeat(fitGridToHits(hits(), 12.23 + off, 120).anchorSec)
      ).toBeLessThan(0.011);
    }
  );
  it.each([119.3, 120.8])(
    'corrects a detector reading of %f BPM, which would drift',
    (bpm) => {
      expect(
        Math.abs(fitGridToHits(hits(), 12.23, bpm).bpm - 120)
      ).toBeLessThan(0.06);
    }
  );
  it('keeps a late tap on the beat it was meant for', () => {
    const at = alignTapToHits(hits(), 15.23 + 0.07, 120);
    expect(Math.abs(at - 15.23)).toBeLessThan(0.011);
  });
  it('leaves the grid alone when nothing was heard', () => {
    const quiet = { values: new Float32Array(500), hopSec: 0.01, startSec: 0 };
    expect(fitGridToHits(quiet, 2.6, 120)).toEqual({
      bpm: 120,
      anchorSec: 2.6,
    });
  });
  it('files onsets by song time for the lane', () => {
    const { values, hopSec } = onsetsFromSongStart(hits());
    expect(values.findIndex((v) => v > 0) * hopSec).toBeCloseTo(10.23, 2);
  });
});
