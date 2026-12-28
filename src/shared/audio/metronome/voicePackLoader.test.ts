import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMockAudioContext } from '../__test__/mockAudioContext';
import { startVoiceClip } from './scheduleVoiceSample';
import { syllableForPosition, takadimiLabelForPosition } from './syllableMap';
import type { VoiceManifest } from './types';
import { VoicePackLoader } from './voicePackLoader';

const folder = resolve(__dirname, '../../../../public/count/voice/joe');
const manifest = JSON.parse(
  readFileSync(`${folder}/manifest.json`, 'utf8')
) as VoiceManifest;
const wav = readFileSync(`${folder}/${manifest.file}`);
const wavRate = wav.readUInt32LE(24);
const wavSamples = new Int16Array(new Uint8Array(wav.subarray(44)).buffer);

/** The real pack, decoded from the real file. */
async function loadPack() {
  const mock = createMockAudioContext();
  const ctx = Object.assign(mock, {
    createBuffer: (_channels: number, length: number, sampleRate: number) => {
      const data = new Float32Array(length);
      return {
        length,
        sampleRate,
        duration: length / sampleRate,
        getChannelData: () => data,
        copyToChannel: (from: Float32Array) => data.set(from),
      };
    },
  });
  const data = Float32Array.from(wavSamples, (value) => value / 32768);
  mock.decodeAudioData.mockResolvedValue({
    sampleRate: wavRate,
    getChannelData: () => data,
  } as unknown as AudioBuffer);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => ({
      ok: true,
      json: async () => manifest,
      arrayBuffer: async () => new ArrayBuffer(0),
      url,
    }))
  );
  const pack = new VoicePackLoader();
  await pack.load(ctx as unknown as AudioContext);
  return { pack, ctx, mock };
}

afterEach(() => vi.unstubAllGlobals());

describe('counting voice', () => {
  it('has an audible clip for every sound the metronome asks for', async () => {
    const { pack } = await loadPack();
    const ids = new Set<string>(['uh']);
    for (let length = 1; length <= 12; length++) {
      for (let i = 0; i < length; i++) {
        ids.add(takadimiLabelForPosition(length, i));
        for (let beat = 1; beat <= 12; beat++)
          ids.add(syllableForPosition(length, i, beat).sampleId);
      }
    }
    for (const id of ids) {
      for (const slot of [1, 0.15, 0.1]) {
        const peak = pack
          .getSample(id, slot)
          ?.getChannelData(0)
          .reduce((max, value) => Math.max(max, Math.abs(value)), 0);
        expect(peak, `${id} in ${slot}s`).toBeGreaterThan(0.2);
      }
    }
  });

  it('picks the longest version that fits, and the shortest when none does', async () => {
    const { pack } = await loadPack();
    const full = pack.getSample('beat-1')!.duration;
    const short = pack.getSample('beat-1', 0.153)!.duration;
    expect(full).toBeGreaterThan(0.17);
    expect(short).toBeLessThanOrEqual(0.153);
    expect(short).toBeGreaterThan(0.12);
    expect(pack.getSample('beat-1', 0.01)!.duration).toBeLessThan(0.1);
    expect(pack.getSample('nope')).toBeUndefined();
  });

  // 90 BPM sixteenths gave "one" 153 ms, and the app sped it up 1.8x, pitch and all.
  it.each([0.667, 0.167, 0.1])(
    'keeps the voice at its own pitch in a %ss slot',
    async (slot) => {
      const { pack, ctx, mock } = await loadPack();
      for (const { id } of manifest.samples) {
        startVoiceClip(
          ctx as unknown as AudioContext,
          mock.destination,
          pack,
          id,
          0,
          1,
          slot
        );
        const source = mock._sources.at(-1)!;
        expect(source.playbackRate.value).toBe(1);
        const stops = vi.mocked(source.stop).mock.calls;
        const end = stops.length ? stops[0][0]! : source.buffer!.duration;
        expect(end, `${id} must end before the next sound`).toBeLessThanOrEqual(
          slot
        );
      }
    }
  );

  it('tries again after a failed download', async () => {
    const { ctx } = await loadPack();
    const pack = new VoicePackLoader();
    const works = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 503 }))
    );
    await expect(pack.load(ctx as unknown as AudioContext)).rejects.toThrow(
      '503'
    );
    vi.stubGlobal('fetch', works);
    await pack.load(ctx as unknown as AudioContext);
    expect(pack.isLoaded()).toBe(true);
  });
});
