import { describe, expect, it } from 'vitest';
import { isMediaClockJump, MediaClockTiming, type MediaClockReading } from './mediaClockStep';

const at = (audioTime: number, mediaTime: number, rate = 1): MediaClockReading => ({
  audioTime,
  mediaTime,
  rate,
});

describe('isMediaClockJump', () => {
  it('calls a loop wrap or a seek a jump, either way', () => {
    expect(isMediaClockJump(at(2.3, 2.3), at(2.32, 0))).toBe(true);
    expect(isMediaClockJump(at(1, 1), at(1.016, 30))).toBe(true);
  });

  it('does not call a stall, a hold or a coarse clock catching up a jump', () => {
    expect(isMediaClockJump(at(0, 0.2), at(0.35, 0.55))).toBe(false);
    expect(isMediaClockJump(at(0, 0.02), at(0.04, 0.02))).toBe(false);
    expect(isMediaClockJump(at(0, 1), at(0.016, 1.25))).toBe(false);
  });
});

describe('MediaClockTiming', () => {
  it('takes the first reading as the reference', () => {
    const timing = new MediaClockTiming();
    expect(timing.observe(at(10, 2))).toEqual({ kind: 'fresh' });
    expect(timing.audioTimeAt(2.5)).toBeCloseTo(10.5, 9);
  });

  it('keeps the reference through steady playback and a stall', () => {
    const timing = new MediaClockTiming();
    timing.observe(at(0, 0));
    for (let t = 0.016; t <= 0.2; t += 0.016) expect(timing.observe(at(t, t)).kind).toBe('steady');
    expect(timing.observe(at(0.55, 0.55)).kind).toBe('steady');
  });

  it('re-anchors when the clock holds after a seek, reporting what already sounded', () => {
    const timing = new MediaClockTiming();
    timing.observe(at(0, 2.3));
    expect(timing.observe(at(0.1, 0)).kind).toBe('jumped');
    // Measured: 0.020 at 26 ms after the seek, then a hold.
    expect(timing.observe(at(0.126, 0.02)).kind).toBe('steady');
    const held = timing.observe(at(0.17, 0.026));
    expect(held).toEqual({ kind: 'drifted', soundedUpTo: expect.closeTo(0.07, 6) as number });
    // Re-timed from the held reading: song 0.5 is 0.474 s later.
    expect(timing.audioTimeAt(0.5)).toBeCloseTo(0.644, 6);
  });

  it('re-anchors on a speed change', () => {
    const timing = new MediaClockTiming();
    timing.observe(at(0, 0));
    const update = timing.observe(at(0.016, 0.016, 0.5));
    expect(update.kind).toBe('drifted');
    expect(timing.audioTimeAt(0.516)).toBeCloseTo(1.016, 6);
  });

  it('starts over after reset', () => {
    const timing = new MediaClockTiming();
    timing.observe(at(0, 0));
    timing.reset();
    expect(timing.observe(at(5, 0)).kind).toBe('fresh');
  });
});
