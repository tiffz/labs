import { DRUM_SAMPLE_URLS } from '../drumSampleUrls';

export type MetronomeDrum = 'dum' | 'tak' | 'ka';

const DRUMS: MetronomeDrum[] = ['dum', 'tak', 'ka'];

/** Loads the metronome's drum samples (over 2 MB of WAV), so call it only when drums will sound. */
export class DrumPackLoader {
  private buffers = new Map<MetronomeDrum, AudioBuffer>();
  private loading: Promise<void> | null = null;

  /** Joins a load already running; otherwise fetches whatever is still missing. */
  load(ctx: AudioContext): Promise<void> {
    this.loading ??= this.loadMissing(ctx).finally(() => {
      this.loading = null;
    });
    return this.loading;
  }

  getSample(name: MetronomeDrum): AudioBuffer | undefined {
    return this.buffers.get(name);
  }

  private async loadMissing(ctx: AudioContext): Promise<void> {
    await Promise.all(DRUMS.map(async (name) => {
      if (this.buffers.has(name)) return;
      try {
        const resp = await fetch(DRUM_SAMPLE_URLS[name]);
        this.buffers.set(name, await ctx.decodeAudioData(await resp.arrayBuffer()));
      } catch {
        // This drum stays silent; the next load tries it again.
      }
    }));
  }
}
