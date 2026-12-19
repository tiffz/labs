import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderTransposedOffline } from './renderTransposedOffline';
import type { StretchNodeLike, StretchSchedule } from './stretchNode';

describe('renderTransposedOffline', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('renders at the speed setting for tempo and the transpose for pitch, separately', async () => {
    const made: Array<{ frames: number }> = [];
    vi.stubGlobal(
      'OfflineAudioContext',
      vi.fn(function (this: unknown, _channels: number, frames: number) {
        made.push({ frames });
        return {
          destination: {},
          createGain: () => ({ gain: { value: 1 }, connect() {} }),
          startRendering: async () => ({ frames }),
        };
      })
    );
    const schedules: StretchSchedule[] = [];
    const node: StretchNodeLike = {
      inputTime: 0,
      connect: () => undefined,
      disconnect: () => undefined,
      schedule: (s) => void schedules.push(s),
      addBuffers: async () => 0,
      dropBuffers: async () => 0,
    };
    const buffer = {
      duration: 10,
      sampleRate: 48000,
      numberOfChannels: 2,
      getChannelData: () => new Float32Array(2),
    } as unknown as AudioBuffer;

    await renderTransposedOffline({
      tracks: [{ buffer, gain: 1 }],
      playbackRate: 0.5,
      transposeSemitones: 4,
      channels: 2,
      createNode: async () => node,
    });

    expect(made[0]!.frames).toBe(20 * 48000);
    expect(schedules).toEqual([
      { active: true, output: 0, input: 0, rate: 0.5, semitones: 4 },
    ]);
  });
});
