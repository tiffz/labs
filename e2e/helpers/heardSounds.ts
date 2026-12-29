import { expect, type Page } from '@playwright/test';

/** One sound the page scheduled, timed by when it is heard rather than when its source starts. */
export interface HeardSound {
  /** File the buffer came from, e.g. `click.mp3`; `synth` for an oscillator. */
  name: string;
  /** Audio-clock time the sound is first heard: its start plus any silence in the file not skipped. */
  heard: number;
  /** Which audio clock it plays on. Times on two clocks do not compare. */
  clock: number;
}

declare global {
  interface Window {
    __heardSounds?: HeardSound[];
  }
}

/** Record every sound the page schedules, from before app code runs. Read it with `heardSounds`. */
export async function installHeardSoundsProbe(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.__heardSounds = [];
    const clocks: BaseAudioContext[] = [];
    const clockOf = (ctx: BaseAudioContext) => {
      if (!clocks.includes(ctx)) clocks.push(ctx);
      return clocks.indexOf(ctx);
    };
    // Name each decoded buffer after its file: fetch, then arrayBuffer, then decodeAudioData.
    const fileOf = new WeakMap<ArrayBuffer, string>();
    const nameOf = new WeakMap<AudioBuffer, string>();
    const arrayBuffer = Response.prototype.arrayBuffer;
    Response.prototype.arrayBuffer = async function (this: Response) {
      const bytes = await arrayBuffer.call(this);
      // A production build serves <name>-<8-char hash>.<ext>.
      const file = this.url.split('?')[0].split('/').pop() ?? '';
      fileOf.set(bytes, file.replace(/-[\w-]{8}(\.\w+)$/, '$1'));
      return bytes;
    };
    const decode = BaseAudioContext.prototype.decodeAudioData;
    BaseAudioContext.prototype.decodeAudioData = function (this: BaseAudioContext, bytes: ArrayBuffer, ...rest) {
      const name = fileOf.get(bytes) ?? '';
      const decoded = decode.call(this, bytes, ...rest);
      void decoded.then((buffer) => nameOf.set(buffer, name)).catch(() => undefined);
      return decoded;
    } as typeof decode;

    const onsets = new WeakMap<AudioBuffer, number>();
    const onsetOf = (buffer: AudioBuffer) => {
      const known = onsets.get(buffer);
      if (known !== undefined) return known;
      const samples = buffer.getChannelData(0);
      let peak = 0;
      for (const s of samples) peak = Math.max(peak, Math.abs(s));
      const onset = samples.findIndex((s) => Math.abs(s) >= peak * 0.05) / buffer.sampleRate;
      onsets.set(buffer, onset);
      return onset;
    };
    const bufferStart = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (this: AudioBufferSourceNode, ...args: number[]) {
      const [when = 0, offset = 0] = args;
      if (this.buffer) {
        window.__heardSounds!.push({
          name: nameOf.get(this.buffer) ?? '',
          heard:
            Math.max(when, this.context.currentTime) +
            (onsetOf(this.buffer) - offset) / this.playbackRate.value,
          clock: clockOf(this.context),
        });
      }
      return bufferStart.apply(this, args as Parameters<typeof bufferStart>);
    };
    const oscillatorStart = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (this: OscillatorNode, when = 0) {
      window.__heardSounds!.push({
        name: 'synth',
        heard: Math.max(when, this.context.currentTime),
        clock: clockOf(this.context),
      });
      return oscillatorStart.call(this, when);
    };
  });
}

/** Clicks and notes recorded so far. */
export async function heardSounds(page: Page): Promise<{ clicks: HeardSound[]; notes: HeardSound[] }> {
  const all = await page.evaluate(() => window.__heardSounds!);
  return {
    clicks: all.filter((s) => s.name === 'click.mp3'),
    notes: all.filter((s) => s.name !== 'click.mp3'),
  };
}

/**
 * Run the page about six times slower than a fast laptop, as a slow phone would. CI runners are
 * already about half that laptop's speed, and the throttle multiplies whatever machine it runs on.
 */
export async function slowDevice(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: process.env.CI ? 3 : 6 });
}

/** Every bar that starts under these clicks has a chord on its first click, on the same clock. */
export function expectChordOnEachBar(clicks: HeardSound[], notes: HeardSound[], beatsPerBar: number): void {
  clicks.forEach((click, i) => {
    if (i % beatsPerBar !== 0) return;
    const nearest = Math.min(
      ...notes.filter((note) => note.clock === click.clock).map((note) => Math.abs(note.heard - click.heard)),
    );
    expect(nearest, `chord at click ${i + 1}`).toBeLessThan(0.005);
  });
}
