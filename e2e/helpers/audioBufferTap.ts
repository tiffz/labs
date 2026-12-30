import type { Page } from '@playwright/test';

export interface AudioBufferTapStartEvent {
  node: AudioBufferSourceNode;
  context: BaseAudioContext;
  buffer: AudioBuffer | null;
  /** Clamped scheduled audio-clock start time: `Math.max(when ?? 0, context.currentTime)`. */
  when: number;
  offset: number;
  rate: number;
  /** File the buffer was decoded from (hash-stripped), or `labelCreatedBuffersAs` if synthesized. */
  sample: string;
  /** Seconds from buffer start to first sample >= 5% of peak (0 if buffer is null/empty). */
  onset: number;
  /** `(onset - offset) / rate` in seconds. */
  delaySec: number;
  /** `when + delaySec` — audio-clock time the sound is first heard. */
  heard: number;
  /** Stable integer id for `context`. Times from two clocks do not compare. */
  clock: number;
}

export interface AudioBufferTapStopEvent {
  node: AudioBufferSourceNode;
  when: number;
}

export interface LabsAudioBufferTap {
  clockOf: (ctx: BaseAudioContext) => number;
  onStart: (listener: (event: AudioBufferTapStartEvent) => void) => void;
  onStop: (listener: (event: AudioBufferTapStopEvent) => void) => void;
}

declare global {
  interface Window {
    __labsAudioTap?: LabsAudioBufferTap;
  }
}

export interface AudioBufferTapOptions {
  /** Optional label for buffers created via `BaseAudioContext.prototype.createBuffer`. */
  labelCreatedBuffersAs?: string;
}

/**
 * Single shared Web Audio buffer-source tap for Playwright playback smokes.
 *
 * Patches `Response.prototype.arrayBuffer`, `BaseAudioContext.prototype.decodeAudioData`,
 * `AudioBufferSourceNode.prototype.start`, and `AudioBufferSourceNode.prototype.stop` once per
 * page, exposing `window.__labsAudioTap` so specs subscribe without re-implementing prototype
 * patching or scheduled-time math.
 */
export async function installAudioBufferTap(
  page: Page,
  options: AudioBufferTapOptions = {},
): Promise<void> {
  await page.addInitScript((opts: AudioBufferTapOptions) => {
    if (window.__labsAudioTap) return;

    const clocks: BaseAudioContext[] = [];
    const clockOf = (ctx: BaseAudioContext): number => {
      let idx = clocks.indexOf(ctx);
      if (idx === -1) {
        idx = clocks.length;
        clocks.push(ctx);
      }
      return idx;
    };

    const bytesSource = new WeakMap<ArrayBuffer, string>();
    const bufferSource = new WeakMap<AudioBuffer, string>();
    const onsets = new WeakMap<AudioBuffer, number>();

    const onsetOf = (buffer: AudioBuffer | null): number => {
      if (!buffer || buffer.length === 0) return 0;
      const known = onsets.get(buffer);
      if (known !== undefined) return known;
      const samples = buffer.getChannelData(0);
      let peak = 0;
      for (const s of samples) peak = Math.max(peak, Math.abs(s));
      const idx = samples.findIndex((s) => Math.abs(s) >= peak * 0.05);
      const onset = idx >= 0 ? idx / buffer.sampleRate : 0;
      onsets.set(buffer, onset);
      return onset;
    };

    const originalArrayBuffer = Response.prototype.arrayBuffer;
    Response.prototype.arrayBuffer = async function (this: Response) {
      const bytes = await originalArrayBuffer.call(this);
      // A production build serves /assets/<name>-<8-char hash>.<ext> (vite.config.ts
      // assetFileNames); name the sample by its source file in either build.
      const path = this.url.split('?')[0].replace(/^[a-z]+:\/\/[^/]+/, '');
      const file = path.split('/').pop() ?? '';
      bytesSource.set(
        bytes,
        /^\/assets\/[^/]+$/.test(path) ? file.replace(/-[\w-]{8}(\.\w+)$/, '$1') : file,
      );
      return bytes;
    };

    if (opts.labelCreatedBuffersAs) {
      const createdLabel = opts.labelCreatedBuffersAs;
      const originalCreate = BaseAudioContext.prototype.createBuffer;
      BaseAudioContext.prototype.createBuffer = function (
        this: BaseAudioContext,
        ...args: Parameters<typeof originalCreate>
      ) {
        const made = originalCreate.apply(this, args);
        bufferSource.set(made, createdLabel);
        return made;
      };
    }

    const originalDecode = BaseAudioContext.prototype.decodeAudioData;
    BaseAudioContext.prototype.decodeAudioData = function (
      this: BaseAudioContext,
      bytes: ArrayBuffer,
      ...rest
    ) {
      const name = bytesSource.get(bytes) ?? '';
      const decoded = originalDecode.call(this, bytes, ...rest);
      void decoded.then((buffer) => bufferSource.set(buffer, name)).catch(() => undefined);
      return decoded;
    } as typeof originalDecode;

    const startListeners: Array<(event: AudioBufferTapStartEvent) => void> = [];
    const stopListeners: Array<(event: AudioBufferTapStopEvent) => void> = [];

    const originalStart = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (
      this: AudioBufferSourceNode,
      ...args: number[]
    ) {
      const [rawWhen = 0, offset = 0] = args;
      const when = Math.max(rawWhen, this.context.currentTime);
      const rate = this.playbackRate.value;
      const onset = onsetOf(this.buffer);
      const delaySec = (onset - offset) / rate;
      const event: AudioBufferTapStartEvent = {
        node: this,
        context: this.context,
        buffer: this.buffer,
        when,
        offset,
        rate,
        sample: (this.buffer && bufferSource.get(this.buffer)) ?? '',
        onset,
        delaySec,
        heard: when + delaySec,
        clock: clockOf(this.context),
      };
      for (const listener of startListeners) listener(event);
      return originalStart.apply(this, args as Parameters<typeof originalStart>);
    };

    const originalStop = AudioBufferSourceNode.prototype.stop;
    AudioBufferSourceNode.prototype.stop = function (
      this: AudioBufferSourceNode,
      when?: number,
    ) {
      const event: AudioBufferTapStopEvent = {
        node: this,
        when: when ?? this.context.currentTime,
      };
      for (const listener of stopListeners) listener(event);
      return originalStop.call(this, when);
    };

    window.__labsAudioTap = {
      clockOf,
      onStart: (listener) => {
        startListeners.push(listener);
      },
      onStop: (listener) => {
        stopListeners.push(listener);
      },
    };
  }, options);
}
