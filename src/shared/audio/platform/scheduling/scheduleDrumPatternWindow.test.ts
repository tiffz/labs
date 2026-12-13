// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { parseRhythm } from '../../../rhythm/rhythmParser';
import { scheduleDrumPatternWindow } from './scheduleDrumPatternWindow';

describe('scheduleDrumPatternWindow', () => {
  it('schedules hits in the beat window', () => {
    const rhythm = parseRhythm('D---', { numerator: 4, denominator: 4 });
    const playAt = vi.fn();
    scheduleDrumPatternWindow({
      rhythm,
      timeSignature: { numerator: 4, denominator: 4 },
      tempo: 120,
      volume: 100,
      scheduledUpToBeats: 0,
      scheduleEndBeats: 1,
      startAudioTime: 1,
      playAt,
    });
    expect(playAt).toHaveBeenCalled();
    const [, audioTime] = playAt.mock.calls[0]!;
    expect(audioTime).toBeGreaterThanOrEqual(1);
  });

  it('schedules a hit once when back-to-back windows meet exactly on it', () => {
    // Schedulers pass contiguous windows: each starts where the last ended. A window ending exactly
    // on a hit (a 1-beat horizon from a first tick at beat 0) used to include it, and so did the
    // next window, so Stanza played beat 2 twice.
    const rhythm = parseRhythm('D---D---D---D---', { numerator: 4, denominator: 4 });
    const playAt = vi.fn();
    const window = (from: number, to: number) =>
      scheduleDrumPatternWindow({
        rhythm,
        timeSignature: { numerator: 4, denominator: 4 },
        tempo: 120,
        volume: 100,
        scheduledUpToBeats: from,
        scheduleEndBeats: to,
        startAudioTime: 0,
        playAt,
      });
    window(-0.1, 1);
    window(1, 2);
    window(2, 2.6);
    const times = playAt.mock.calls.map(([, audioTime]) => audioTime as number);
    expect(times).toEqual([0, 0.5, 1]);
  });

  it('skips scheduling when volume is zero', () => {
    const rhythm = parseRhythm('D---', { numerator: 4, denominator: 4 });
    const playAt = vi.fn();
    scheduleDrumPatternWindow({
      rhythm,
      timeSignature: { numerator: 4, denominator: 4 },
      tempo: 120,
      volume: 0,
      scheduledUpToBeats: 0,
      scheduleEndBeats: 4,
      startAudioTime: 0,
      playAt,
    });
    expect(playAt).not.toHaveBeenCalled();
  });
});
