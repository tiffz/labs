import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  StretchNodeLike,
  StretchSchedule,
} from '../../shared/audio/stretchNode';
import type { StanzaStemTrack } from '../db/stanzaDb';
import { StanzaLocalTransposeStemBus } from './stanzaLocalTransposeStemBus';

const ctx = {
  currentTime: 0,
  sampleRate: 48000,
  state: 'running',
  destination: {},
  resume: async () => undefined,
  createGain: () => ({ gain: { value: 1 }, connect() {}, disconnect() {} }),
};

class FakeStretch implements StretchNodeLike {
  inputTime = 0;
  schedules: StretchSchedule[] = [];
  connect() {
    return undefined;
  }
  disconnect() {}
  async addBuffers() {
    return 0;
  }
  async dropBuffers() {
    return 0;
  }
  schedule(change: StretchSchedule) {
    this.schedules.push(change);
  }
}

const buf = (seconds: number) =>
  ({
    duration: seconds,
    numberOfChannels: 2,
    sampleRate: 48000,
    getChannelData: () => new Float32Array(2),
  }) as unknown as AudioBuffer;

describe('StanzaLocalTransposeStemBus', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('starts every audible layer at the element position and tempo, and leaves muted ones off', async () => {
    const nodes: FakeStretch[] = [];
    const bus = new StanzaLocalTransposeStemBus({
      createContext: () => ({
        context: ctx as unknown as AudioContext,
        dispose: () => undefined,
      }),
      createNode: async () => {
        const n = new FakeStretch();
        nodes.push(n);
        return n;
      },
    });
    bus.setBuffers(
      buf(200),
      new Map([
        ['drums', buf(200)],
        ['bass', buf(200)],
      ])
    );
    const stems: StanzaStemTrack[] = [
      { id: 'drums', label: 'Drums', localBlob: new Blob(), gain: 0.8 },
      { id: 'bass', label: 'Bass', localBlob: new Blob(), muted: true },
    ];
    const media = { currentTime: 42, playbackRate: 0.75, paused: false };
    bus.startOrRestart(media, -3, false, 1, stems);
    for (let i = 0; i < 10; i++) await Promise.resolve();
    for (let i = 0; i < 20; i++) {
      ctx.currentTime += 0.02;
      media.currentTime += 0.02 * media.playbackRate;
      vi.advanceTimersByTime(20);
    }

    expect(nodes).toHaveLength(2);
    const [main, drums] = nodes.map((n) => n.schedules.at(-1)!);
    expect(drums).toEqual(main);
    const heard =
      main!.input! + (ctx.currentTime - main!.output!) * main!.rate!;
    expect(Math.abs(heard - media.currentTime)).toBeLessThan(0.01);
    for (const n of nodes) {
      expect(n.schedules.at(-1)).toMatchObject({
        active: true,
        rate: 0.75,
        semitones: -3,
      });
    }
    bus.dispose();
  });
});
