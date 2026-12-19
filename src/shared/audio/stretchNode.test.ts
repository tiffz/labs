import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadBufferIntoStretchNode, type StretchNodeLike } from './stretchNode';

const buffer = (sampleRate: number, length: number) =>
  ({
    duration: length / sampleRate,
    sampleRate,
    numberOfChannels: 1,
    getChannelData: () => new Float32Array(length),
  }) as unknown as AudioBuffer;

describe('loadBufferIntoStretchNode', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** The node counts samples at the context rate: 44.1 kHz audio as it is would run 8.8% fast. */
  for (const [from, to] of [
    [44100, 48000],
    [48000, 44100],
    [48000, 48000],
  ] as const) {
    it(`gives a ${to} Hz context a second of samples per second of ${from} Hz audio`, async () => {
      vi.stubGlobal(
        'OfflineAudioContext',
        function (_channels: number, length: number, rate: number) {
          return {
            destination: {},
            createBufferSource: () => ({ connect() {}, start() {} }),
            startRendering: async () => buffer(rate, length),
          };
        }
      );
      let frames = 0;
      const node = {
        addBuffers: async (channels: Float32Array[]) => {
          frames = channels[0]!.length;
        },
      } as unknown as StretchNodeLike;
      await loadBufferIntoStretchNode(node, buffer(from, from * 2), to);
      expect(frames).toBe(to * 2);
    });
  }
});

describe('preloadStretchLibrary', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.doUnmock('signalsmith-stretch');
    vi.doUnmock('signalsmith-stretch?url');
    vi.resetModules();
  });

  async function withLibrary(start: () => Promise<unknown>) {
    vi.resetModules();
    const library = Object.assign(vi.fn(start), { moduleUrl: undefined });
    vi.doMock('signalsmith-stretch', () => ({ default: library }));
    vi.doMock('signalsmith-stretch?url', () => ({ default: '/stretch.mjs' }));
    vi.stubGlobal('OfflineAudioContext', function () {});
    const { preloadStretchLibrary } = await import('./stretchNode');
    return { library, preloadStretchLibrary };
  }

  it('starts one real node, from the library file and not its minified source', async () => {
    const { library, preloadStretchLibrary } = await withLibrary(async () => ({
      disconnect() {},
    }));
    await preloadStretchLibrary();
    await preloadStretchLibrary();
    expect(library).toHaveBeenCalledTimes(1);
    expect(library.moduleUrl).toBe('/stretch.mjs');
  });

  it('fails when the worklet never starts, and tries again next time', async () => {
    const { library, preloadStretchLibrary } = await withLibrary(
      () => new Promise(() => {})
    );
    vi.useFakeTimers();
    for (const attempt of [1, 2]) {
      const failed = expect(preloadStretchLibrary()).rejects.toThrow(
        'Could not load pitch shift'
      );
      await vi.waitFor(() => expect(library).toHaveBeenCalledTimes(attempt));
      await vi.advanceTimersByTimeAsync(20_000);
      await failed;
    }
  });
});
