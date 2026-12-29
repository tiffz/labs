import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import {
  perfMsToAudioContextTime,
  secPerSixteenthAtBpm,
  SteadyAudioClock,
} from './measureClock';

describe('measureClock', () => {
  beforeEach(() => {
    vi.spyOn(performance, 'now').mockReturnValue(1000);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('secPerSixteenthAtBpm falls back for invalid tempo', () => {
    expect(secPerSixteenthAtBpm(0)).toBeCloseTo(60 / 80 / 4, 6);
    expect(secPerSixteenthAtBpm(120)).toBeCloseTo(0.125, 6);
  });

  it('perfMsToAudioContextTime converts performance time to audio time', () => {
    const ctx = { currentTime: 5 } as AudioContext;
    expect(perfMsToAudioContextTime(ctx, 1500)).toBeCloseTo(5.5, 6);
    expect(perfMsToAudioContextTime(ctx, 500)).toBeCloseTo(4.5, 6);
  });

  describe('SteadyAudioClock', () => {
    const at = (perfMs: number, currentTime: number) => {
      vi.spyOn(performance, 'now').mockReturnValue(perfMs);
      return { currentTime } as AudioContext;
    };

    it('spaces measures evenly though the audio clock steps in blocks', () => {
      const clock = new SteadyAudioClock();
      clock.sync(at(1000, 2));
      const m0 = clock.audioTimeAt(at(1000, 2), 1180).time;
      // Two seconds on, the audio clock reads 8 ms behind.
      const m1 = clock.audioTimeAt(at(3000, 3.992), 3180);
      expect(m1.time - m0).toBeCloseTo(2, 6);
      expect(m1.shiftSec).toBe(0);
    });

    it('follows the audio clock after a stall, and says how far it moved', () => {
      const clock = new SteadyAudioClock();
      clock.sync(at(1000, 2));
      // The audio clock stood still for half a second.
      const next = clock.audioTimeAt(at(3000, 3.5), 3180);
      expect(next.time).toBeCloseTo(3.68, 6);
      expect(next.shiftSec).toBeCloseTo(-0.5, 6);
    });
  });
});
