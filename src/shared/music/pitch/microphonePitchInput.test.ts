// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MicrophonePitchInput } from './microphonePitchInput';

class FakeAudioContext {
  state = 'running';
  createMediaStreamSource = () => ({ connect: vi.fn() });
  createAnalyser = () => ({ fftSize: 0, getFloatTimeDomainData: vi.fn() });
  close = vi.fn();
  resume = vi.fn(async () => undefined);
}

describe('MicrophonePitchInput', () => {
  const stopTrack = vi.fn();
  let openMic: () => void;

  beforeEach(() => {
    stopTrack.mockClear();
    const track = { stop: stopTrack, label: 'Built-in mic' };
    const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
    vi.stubGlobal('AudioContext', FakeAudioContext);
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.stubGlobal('navigator', {
      mediaDevices: { getUserMedia: () => new Promise((resolve) => (openMic = () => resolve(stream))) },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('turns the mic off when it is stopped before the browser finishes opening it', async () => {
    const input = new MicrophonePitchInput({});
    const started = input.start();
    input.stop();
    openMic();
    await started;
    expect(stopTrack).toHaveBeenCalledTimes(1);
    expect(input.isRunning()).toBe(false);
  });

  it('starts normally when nobody stops it', async () => {
    const input = new MicrophonePitchInput({});
    const started = input.start();
    openMic();
    await started;
    expect(input.isRunning()).toBe(true);
    expect(stopTrack).not.toHaveBeenCalled();
  });
});
