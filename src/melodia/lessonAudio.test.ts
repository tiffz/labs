// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadClickSample } from '../shared/audio/clickService';
import { parseTune } from './curriculum/notation';
import { LessonAudio, SoundBlockedError } from './lessonAudio';

vi.mock('../shared/audio/clickService', async (original) => ({
  ...(await original<typeof import('../shared/audio/clickService')>()),
  loadClickSample: vi.fn(),
}));
vi.mock('../shared/playback/instruments/pianoSynth', () => ({
  PianoSynthesizer: class {
    connect() {}
    dispose() {}
    playNote() {}
  },
}));

let clicks: { at: number; rate: number; buffer: unknown }[] = [];
let state = 'running';

class FakeContext {
  currentTime = 5;
  sampleRate = 44100;
  destination = {};
  get state() {
    return state;
  }
  resume = () => new Promise<void>(() => {});
  close = async () => {};
  createBuffer = (_channels: number, length: number) => ({ getChannelData: () => new Float32Array(length) });
  createGain = () => ({ gain: { setValueAtTime() {} }, connect() {}, disconnect() {} });
  createBufferSource = () => {
    const source = {
      buffer: null as unknown,
      playbackRate: { value: 1 },
      connect() {},
      disconnect() {},
      stop() {},
      start: (at: number) => clicks.push({ at, rate: source.playbackRate.value, buffer: source.buffer }),
    };
    return source;
  };
}

const sample = { buffer: { name: 'click' } as unknown as AudioBuffer };

beforeEach(() => {
  clicks = [];
  state = 'running';
  vi.stubGlobal('AudioContext', FakeContext);
  vi.mocked(loadClickSample).mockResolvedValue(sample);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('LessonAudio.startRun', () => {
  it.each([
    [60, 4],
    [66, 4],
    [72, 3],
  ])('at %s bpm in %s, counts in one bar and clicks every beat exactly', async (bpm, beatsPerBar) => {
    const bar = beatsPerBar === 4 ? 'd4 r4 m2' : 'd4 r2';
    const run = await new LessonAudio().startRun(parseTune('t', `${bar} | ${bar}`, { bpm, beatsPerBar }));
    expect(clicks).toHaveLength(beatsPerBar * 3);
    const first = clicks[0]!.at;
    clicks.forEach((click, i) => {
      expect(click.at).toBeCloseTo(first + (i * 60) / bpm, 6);
      expect(click.rate > 1, `click ${i} accent`).toBe(i % beatsPerBar === 0);
    });
    // The position reads 0 on the first beat after the count-in.
    expect(run!.position()).toBeCloseTo(5 - clicks[beatsPerBar]!.at, 6);
  });

  it('still clicks when the sample fails or never arrives', async () => {
    const tune = parseTune('t', 'd1');
    vi.mocked(loadClickSample).mockResolvedValue(null);
    await new LessonAudio().startRun(tune);
    expect(clicks).toHaveLength(8);
    clicks = [];
    vi.useFakeTimers();
    vi.mocked(loadClickSample).mockReturnValue(new Promise(() => {}));
    const started = new LessonAudio().startRun(tune);
    await vi.advanceTimersByTimeAsync(2100);
    expect(await started).not.toBeNull();
    expect(clicks).toHaveLength(8);
  });

  it('says blocked when the browser refuses, and stays quiet when something newer started', async () => {
    const audio = new LessonAudio();
    const tune = parseTune('t', 'd1');
    const first = audio.startRun(tune);
    audio.stop();
    expect(await first).toBeNull();
    expect(clicks).toHaveLength(0);
    state = 'suspended';
    vi.useFakeTimers();
    const refused = expect(new LessonAudio().startRun(tune)).rejects.toBeInstanceOf(SoundBlockedError);
    await vi.advanceTimersByTimeAsync(1600);
    await refused;
  });
});
