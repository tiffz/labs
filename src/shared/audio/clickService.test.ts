import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMockAudioContext } from './__test__/mockAudioContext';
import { clickLeadSec, loadClickSample, playClickSampleAt } from './clickService';

/** 1 kHz rate: 46 silent samples are 46 ms, as `click.mp3` opens. */
const samples = new Float32Array(100).fill(0.8, 46);
const fakeBuffer = {
  duration: 0.1,
  sampleRate: 1000,
  getChannelData: () => samples,
} as unknown as AudioBuffer;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('loadClickSample', () => {
  it('decodes and caches the sample per URL', async () => {
    const ctx = createMockAudioContext();
    ctx.decodeAudioData.mockResolvedValue(fakeBuffer);
    const fetchSpy = vi.fn(async () => ({ arrayBuffer: async () => new ArrayBuffer(8) }));
    vi.stubGlobal('fetch', fetchSpy);

    const url = `/click-${Math.random()}.mp3`;
    const first = await loadClickSample(ctx as unknown as AudioContext, url);
    const second = await loadClickSample(ctx as unknown as AudioContext, url);

    expect(first?.buffer).toBe(fakeBuffer);
    expect(second?.buffer).toBe(fakeBuffer);
    expect(fetchSpy).toHaveBeenCalledOnce();
  });

  it('returns null instead of throwing when fetch fails', async () => {
    const ctx = createMockAudioContext();
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('offline'))));
    const result = await loadClickSample(ctx as unknown as AudioContext, `/missing-${Math.random()}.mp3`);
    expect(result).toBeNull();
  });
});

describe('clickLeadSec', () => {
  const bufferOf = (data: number[]) =>
    ({ sampleRate: 1000, getChannelData: () => Float32Array.from(data) }) as unknown as AudioBuffer;

  it('is the silence before the click', () => {
    expect(clickLeadSec(fakeBuffer)).toBeCloseTo(0.046, 5);
  });

  it('ignores the faint noise an MP3 leaves before the click', () => {
    expect(clickLeadSec(bufferOf([0.001, -0.002, 0.001, -0.9, 0.5]))).toBeCloseTo(0.003, 5);
  });

  it('is zero for a click that starts at once, and for a silent file', () => {
    expect(clickLeadSec(bufferOf([0.9, 0.1]))).toBe(0);
    expect(clickLeadSec(bufferOf([0, 0, 0]))).toBe(0);
  });
});

describe('playClickSampleAt', () => {
  it('skips the silence, so the click is heard at the requested time, with clamped volume', () => {
    const ctx = createMockAudioContext();
    ctx._time = 1;
    playClickSampleAt(ctx as unknown as AudioContext, { buffer: fakeBuffer }, 2.5, 1.7, 1.5);

    const source = ctx._sources[0];
    expect(source.start).toHaveBeenCalledWith(2.5, 0.046);
    expect((source as unknown as { playbackRate: { value: number } }).playbackRate.value).toBe(1.5);
    expect(ctx._gains[0].gain.setValueAtTime).toHaveBeenCalledWith(1, 2.5);
  });

  it('never schedules in the past (clamps to just after currentTime)', () => {
    const ctx = createMockAudioContext();
    ctx._time = 5;
    playClickSampleAt(ctx as unknown as AudioContext, { buffer: fakeBuffer }, 4, 0.5);

    const startArg = (ctx._sources[0].start as ReturnType<typeof vi.fn>).mock.calls[0][0] as number;
    expect(startArg).toBeCloseTo(5.002, 5);
  });
});
