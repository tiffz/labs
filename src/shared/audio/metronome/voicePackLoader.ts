import type { VoiceManifest } from './types';

/** The spoken count: one audio file holding every sound, each in a few lengths. */
export class VoicePackLoader {
  /** Each sound's versions, longest first. */
  private versions = new Map<string, AudioBuffer[]>();
  private loadPromise: Promise<void> | null = null;
  private basePath: string;

  constructor(options?: { basePath?: string }) {
    this.basePath = options?.basePath ?? '/count/voice/joe';
  }

  async load(ctx: AudioContext): Promise<void> {
    if (this.loadPromise) return this.loadPromise;
    this.loadPromise = this.doLoad(ctx).catch((err: unknown) => {
      this.loadPromise = null; // let the next load try again
      throw err;
    });
    return this.loadPromise;
  }

  private async fetchFile(file: string): Promise<Response> {
    const resp = await fetch(`${this.basePath}/${file}`);
    if (!resp.ok)
      throw new Error(`Voice file ${file} failed to load (${resp.status})`);
    return resp;
  }

  private async doLoad(ctx: AudioContext): Promise<void> {
    const manifest = (await (
      await this.fetchFile('manifest.json')
    ).json()) as VoiceManifest;
    const bytes = await (await this.fetchFile(manifest.file)).arrayBuffer();
    const all = await ctx.decodeAudioData(bytes);
    const audio = all.getChannelData(0);
    for (const sample of manifest.samples) {
      const clips = sample.versions.map(({ start, duration }) => {
        const from = Math.round(start * all.sampleRate);
        const clip = ctx.createBuffer(
          1,
          Math.round(duration * all.sampleRate),
          all.sampleRate
        );
        clip.copyToChannel(audio.slice(from, from + clip.length), 0);
        return clip;
      });
      this.versions.set(
        sample.id,
        clips.sort((a, b) => b.duration - a.duration)
      );
    }
  }

  /** The longest version that fits in `maxSec`, or the shortest there is. */
  getSample(id: string, maxSec = Infinity): AudioBuffer | undefined {
    const clips = this.versions.get(id);
    return clips?.find((clip) => clip.duration <= maxSec) ?? clips?.at(-1);
  }

  isLoaded(): boolean {
    return this.versions.size > 0;
  }
}
