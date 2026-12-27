// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockAudioContext, type MockAudioContext } from '../../__test__/mockAudioContext';
import { audioPlayer } from '../../../rhythm/drumAudioPlayer';
import { parseRhythm } from '../../../rhythm/rhythmParser';
import { rhythmPlayer } from '../../../rhythm/rhythmPlayer';
import { useLookAheadBackingBeat } from './useLookAheadBackingBeat';

/**
 * Runs the real rhythmPlayer and AudioPlayer over a fake clock. The main rhythm plays dum and the
 * backing plays ka, so a hit's sound says who played it.
 */
const FOUR_FOUR = { numerator: 4, denominator: 4 };
const MAIN = parseRhythm('D-------D-------', FOUR_FOUR);
const BACKING = parseRhythm('K---K---K---K---', FOUR_FOUR);
const BPM = 120;
const BEAT_SEC = 60 / BPM;
const START_DELAY_SEC = 0.05;

type Buffer = AudioBuffer & { url: string };

let contexts: MockAudioContext[];
let frames: Map<number, FrameRequestCallback>;
let fetchMock: ReturnType<typeof vi.fn>;

function hits(file: string) {
  return contexts.flatMap((ctx, index) =>
    ctx._sources
      .filter((s) => (s.buffer as Buffer | null)?.url.includes(file))
      .map((s) => ({ ctx: index, at: vi.mocked(s.start).mock.calls[0]?.[0] as number, source: s })),
  );
}
const times = (file: string) => hits(file).map((h) => Number(h.at.toFixed(3)));

/** Move every audio clock on by `sec`, one 16 ms frame at a time. */
function run(sec: number) {
  act(() => {
    for (let t = 0; t < sec; t += 0.016) {
      for (const ctx of contexts) ctx._time += 0.016;
      const due = [...frames.values()];
      frames.clear();
      for (const cb of due) cb(performance.now());
    }
  });
}

const play = (bpm = BPM) => rhythmPlayer.play(MAIN, bpm);
const mount = (props: Partial<Parameters<typeof useLookAheadBackingBeat>[0]> = {}) =>
  renderHook((p) => useLookAheadBackingBeat(p), {
    initialProps: { enabled: true, pattern: BACKING, gain: 0.5, ...props },
  });

beforeEach(() => {
  contexts = [];
  frames = new Map();
  let frameId = 0;
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    frames.set(++frameId, cb);
    return frameId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  vi.stubGlobal('AudioContext', function () {
    const ctx = Object.assign(createMockAudioContext(), {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    ctx.decodeAudioData.mockImplementation(async (bytes) => bytes as Buffer);
    contexts.push(ctx);
    return ctx;
  });
  fetchMock = vi.fn(async (url: string) => ({ arrayBuffer: async () => ({ url, duration: 1 }) }));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  rhythmPlayer.stop();
  audioPlayer.destroy();
  vi.unstubAllGlobals();
});

describe('useLookAheadBackingBeat', () => {
  it('downloads nothing and opens no audio before playback', () => {
    mount({ enabled: false });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(contexts).toHaveLength(0);
  });

  it("plays every beat once, on the main player's clock, across the loop boundary", async () => {
    mount();
    await play();
    run(4.2);

    // Two bars of four, then the next loop's hits as they come into the look-ahead.
    const expected = Array.from({ length: 9 }, (_, i) =>
      Number((START_DELAY_SEC + i * BEAT_SEC).toFixed(3)),
    );
    expect(times('ka.wav')).toEqual(expected);
    expect(new Set(hits('ka.wav').map((h) => h.ctx))).toEqual(new Set(hits('dum.wav').map((h) => h.ctx)));
  });

  it('plays beat 1 of each loop once at a tempo whose loop length rounds up', async () => {
    mount();
    await play(173);
    run(12);
    const played = times('ka.wav');
    expect(played.length).toBeGreaterThan(32);
    expect(played).toEqual([...new Set(played)]);
  });

  it('follows a tempo change from the next loop on', async () => {
    mount();
    await play();
    rhythmPlayer.setBpmAtMeasureBoundary(60);
    run(4.2);
    expect(times('ka.wav')).toEqual([0.05, 0.55, 1.05, 1.55, 2.05, 3.05, 4.05]);
  });

  it('starts again from beat 1 when playback restarts', async () => {
    mount();
    await play();
    run(0.4);
    const before = hits('ka.wav').length;
    const restartedAt = contexts[0]._time;
    await play();
    run(0.1);
    expect(times('ka.wav').slice(before)).toEqual([
      Number((restartedAt + START_DELAY_SEC).toFixed(3)),
    ]);
  });

  it("is not cut off by the main rhythm's next stroke, and stops when playback does", async () => {
    const { rerender } = mount();
    await play();
    run(0.3);
    const [first] = hits('ka.wav');
    audioPlayer.stopAllDrumSounds();
    expect(first.source.stop).not.toHaveBeenCalled();

    rerender({ enabled: false, pattern: BACKING, gain: 0.5 });
    expect(first.source.stop).toHaveBeenCalled();
  });
});
