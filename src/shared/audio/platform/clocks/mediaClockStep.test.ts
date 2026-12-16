import { describe, expect, it } from 'vitest';
import {
  isMediaClockJump,
  MEDIA_CLOCK_FROZEN_MARGIN_SEC,
  MEDIA_CLOCK_START_LATENCY_SEC,
  MediaClockTiming,
  type MediaClockReading,
} from './mediaClockStep';

const at = (
  audioTime: number,
  mediaTime: number,
  rate = 1
): MediaClockReading => ({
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
    for (let t = 0.016; t <= 0.2; t += 0.016)
      expect(timing.observe(at(t, t)).kind).toBe('steady');
    expect(timing.observe(at(0.55, 0.55)).kind).toBe('steady');
  });

  it('re-anchors when the clock holds after a seek, reporting what already sounded', () => {
    const timing = new MediaClockTiming();
    timing.observe(at(0, 2.3));
    expect(timing.observe(at(0.1, 0)).kind).toBe('jumped');
    // Measured: 0.020 at 26 ms after the seek, then a hold. The first reading that moves is the
    // reference; beat 1 of the new pass is owed from where it landed.
    expect(timing.observe(at(0.126, 0.02))).toMatchObject({
      kind: 'drifted',
      owedFrom: 0,
    });
    const held = timing.observe(at(0.17, 0.026));
    expect(held).toEqual({
      kind: 'drifted',
      soundedUpTo: expect.closeTo(0.064, 6) as number,
    });
    // Re-timed from the held reading: song 0.5 is 0.474 s later.
    expect(timing.audioTimeAt(0.5)).toBeCloseTo(0.644, 6);
  });

  /*
   * Measured on a looped section of a real song: the wrap lands, the element reads the loop start
   * while it seeks for 90-400 ms, and the music resumes 11-32 ms after `seeked`. Timed from that
   * frozen reading, beat 1 sounded 48-112 ms ahead of the music.
   */
  it('after a loop wrap, times beat 1 from a guess while the clock reads the loop start', () => {
    const timing = new MediaClockTiming();
    timing.observe(at(0, 2.3));
    timing.observe(at(0.016, 2.316));
    expect(timing.observe(at(0.032, 0)).kind).toBe('jumped');
    expect(timing.audioTimeAt(0)).toBeCloseTo(
      0.032 + MEDIA_CLOCK_START_LATENCY_SEC,
      9
    );
    expect(timing.observe(at(0.048, 0)).kind).toBe('steady');
    // Still seeking, frame by frame: the guess stays just ahead of now.
    for (let t = 0.064; t < 0.25; t += 0.016) {
      timing.observe(at(t, 0));
      expect(timing.audioTimeAt(0)).toBeCloseTo(
        Math.max(0.072, t + MEDIA_CLOCK_FROZEN_MARGIN_SEC),
        9
      );
    }
    // The music resumes at 0.26 and the clock reads it 10 ms later.
    expect(timing.observe(at(0.27, 0.01))).toMatchObject({
      kind: 'drifted',
      owedFrom: 0,
    });
    expect(timing.audioTimeAt(0)).toBeCloseTo(0.26, 9);
  });

  it('stops pushing the guess once beat 1 has sounded by it', () => {
    const timing = new MediaClockTiming();
    timing.observe(at(0, 2.3));
    timing.observe(at(0.016, 2.316));
    timing.observe(at(0.032, 0));
    // No frame for 100 ms: beat 1 sounded at the guess, 0.072. Still frozen after.
    expect(timing.observe(at(0.132, 0)).kind).toBe('steady');
    // Moving: everything up to 0.06 of song has sounded by the guess, beat 1 included.
    const moved = timing.observe(at(0.15, 0.01));
    expect(moved).toEqual({
      kind: 'drifted',
      soundedUpTo: expect.closeTo(0.078, 6) as number,
      owedFrom: 0,
    });
  });

  it('re-times at a new speed while still frozen after the guess passed', () => {
    const timing = new MediaClockTiming();
    timing.observe(at(0, 2.3));
    timing.observe(at(0.032, 0));
    // Beat 1 sounded at the guess, 0.072; the speed then halves before the clock moves.
    const halved = timing.observe(at(0.132, 0, 0.5));
    expect(halved.kind).toBe('drifted');
    // From the guess, at the new speed: song 0.05 is 100 ms of audio after it.
    expect(timing.audioTimeAt(0.05)).toBeCloseTo(0.072 + 0.1, 9);
  });

  it('takes a frozen reading after a wrap at its word in a hidden tab', () => {
    const timing = new MediaClockTiming();
    timing.observe(at(0, 2.3), { trustFrozen: true });
    expect(timing.observe(at(1, 0), { trustFrozen: true }).kind).toBe('jumped');
    expect(timing.audioTimeAt(0.5)).toBeCloseTo(1.5, 9);
  });

  it('trusts a forward leap: a stale clock catching up is already moving', () => {
    const timing = new MediaClockTiming();
    timing.observe(at(0, 0));
    expect(timing.observe(at(0.044, 0.39)).kind).toBe('jumped');
    expect(timing.audioTimeAt(0.5)).toBeCloseTo(0.154, 9);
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
