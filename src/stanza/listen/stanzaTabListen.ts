/**
 * Hear the song that is playing in this tab, for tempo detection on YouTube songs.
 *
 * A YouTube player is a cross-origin frame: no API gives its sound. Chrome and Edge on a computer
 * let the user share this tab's sound instead, and that includes the frame. Sound stays in memory
 * and is dropped on `stop()`.
 *
 * Audio is filed by song time, not by arrival. Each stretch of steady playback is a "run"; a pause
 * or a seek ends it. Runs that meet are joined, so pausing keeps what was heard.
 */

export const STANZA_LISTEN_SAMPLE_RATE = 44100;
/**
 * How long after a sound plays the capture hears it. Measured in Chrome on one Mac: 43 ms, 16 of
 * 16 clicks. Prototype: other machines will differ, so a real version must measure it.
 */
const CAPTURE_DELAY_SEC = 0.043;
const POLL_MS = 40;
/** A clock step larger than this is a seek, a stall or a loop wrap, not jitter. */
const RUN_BREAK_SEC = 0.12;
/** The player's clock settles in its first second; readings from then on place the run. */
const SETTLE_SEC = 1;
/** Runs closer than this in song time are one stretch (a pause resumes a hair off). */
const JOIN_GAP_SEC = 0.4;
const CHUNK_FRAMES = 128;

const WORKLET = `registerProcessor('stanza-tab-listen', class extends AudioWorkletProcessor {
  process(inputs) {
    const chans = inputs[0];
    if (chans.length) {
      const mono = new Float32Array(chans[0].length);
      for (const c of chans) for (let i = 0; i < mono.length; i++) mono[i] += c[i] / chans.length;
      this.port.postMessage([currentFrame, mono], [mono.buffer]);
    }
    return true;
  }
});`;

export type StanzaListenErrorKind = 'declined' | 'no-audio' | 'failed';

export class StanzaListenError extends Error {
  constructor(readonly kind: StanzaListenErrorKind) {
    super(kind);
  }
}

export interface StanzaHeardAudio {
  samples: Float32Array;
  sampleRate: number;
  /** Song time of the first sample. */
  startSec: number;
}

export interface StanzaTabListener {
  /** Seconds in the longest unbroken stretch heard. */
  heardSec: () => number;
  /** That stretch, or null when nothing has been heard. */
  heard: () => StanzaHeardAudio | null;
  stop: () => void;
}

interface Run {
  /** Capture-clock seconds when the run opened. */
  openedAt: number;
  /** Capture clock minus song clock, one per reading. */
  offsets: { at: number; offset: number }[];
  chunks: [frame: number, mono: Float32Array][];
}

/** Tab sound needs Chromium on a computer. Safari and Firefox share the screen without its sound. */
export function canListenToTab(): boolean {
  const ua = (
    navigator as Navigator & {
      userAgentData?: { mobile: boolean; brands: { brand: string }[] };
    }
  ).userAgentData;
  return Boolean(
    ua &&
    !ua.mobile &&
    ua.brands.some((b) => b.brand === 'Chromium') &&
    typeof navigator.mediaDevices?.getDisplayMedia === 'function' &&
    typeof AudioWorkletNode === 'function'
  );
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[sorted.length >> 1]!;
}

function runOffset(run: Run): number | null {
  const settled = run.offsets.filter((o) => o.at - run.openedAt >= SETTLE_SEC);
  return settled.length >= 5 ? median(settled.map((o) => o.offset)) : null;
}

/** Song-time span of a run, or null while its clock is still settling. */
function runSpan(run: Run): { start: number; end: number } | null {
  const offset = runOffset(run);
  if (offset == null || run.chunks.length === 0) return null;
  const at = (frame: number) =>
    frame / STANZA_LISTEN_SAMPLE_RATE - offset - CAPTURE_DELAY_SEC;
  return {
    start: at(run.chunks[0]![0]),
    end: at(run.chunks[run.chunks.length - 1]![0] + CHUNK_FRAMES),
  };
}

function longestStretch(
  runs: Run[]
): { runs: Run[]; start: number; end: number } | null {
  const placed = runs
    .map((run) => ({ run, span: runSpan(run) }))
    .filter(
      (p): p is { run: Run; span: { start: number; end: number } } =>
        p.span != null
    )
    .sort((a, b) => a.span.start - b.span.start);
  const stretches: { runs: Run[]; start: number; end: number }[] = [];
  for (const { run, span } of placed) {
    const last = stretches[stretches.length - 1];
    if (last && span.start <= last.end + JOIN_GAP_SEC) {
      last.runs.push(run);
      last.end = Math.max(last.end, span.end);
    } else {
      stretches.push({ runs: [run], ...span });
    }
  }
  return stretches.reduce<(typeof stretches)[number] | null>(
    (best, s) => (best && best.end - best.start >= s.end - s.start ? best : s),
    null
  );
}

/** Hands over the context before anything can fail, so the caller can always close it. */
async function openListener(
  track: MediaStreamTrack,
  onChunk: (chunk: [number, Float32Array]) => void,
  onContext: (ctx: AudioContext) => void
): Promise<AudioContext> {
  const ctx = new AudioContext({ sampleRate: STANZA_LISTEN_SAMPLE_RATE });
  onContext(ctx);
  const url = URL.createObjectURL(
    new Blob([WORKLET], { type: 'text/javascript' })
  );
  try {
    await ctx.audioWorklet.addModule(url);
  } finally {
    URL.revokeObjectURL(url);
  }
  const node = new AudioWorkletNode(ctx, 'stanza-tab-listen', {
    numberOfOutputs: 0,
  });
  node.port.onmessage = (e: MessageEvent<[number, Float32Array]>) =>
    onChunk(e.data);
  ctx.createMediaStreamSource(new MediaStream([track])).connect(node);
  await ctx.resume();
  return ctx;
}

/** Ask to share this tab, then listen. Call from a click: the browser requires one. */
export async function startTabListener(opts: {
  getMediaTime: () => number;
  isPlaying: () => boolean;
  /** Song slowed or sped up is not filed: it would give a slowed or sped-up tempo. */
  getPlaybackRate: () => number;
  /** The user pressed the browser's own "Stop sharing". */
  onEnded: () => void;
}): Promise<StanzaTabListener> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      // Sound cannot be asked for alone; the picture is never read.
      video: { frameRate: 1 },
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
      preferCurrentTab: true,
    } as DisplayMediaStreamOptions);
  } catch (err) {
    throw new StanzaListenError(
      err instanceof DOMException && err.name === 'NotAllowedError'
        ? 'declined'
        : 'failed'
    );
  }
  const track = stream.getAudioTracks()[0];
  if (!track) {
    stream.getTracks().forEach((t) => t.stop());
    throw new StanzaListenError('no-audio');
  }

  const runs: Run[] = [];
  let open: Run | null = null;
  let poll = 0;
  let stopped = false;
  let ctx: AudioContext | null = null;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    window.clearInterval(poll);
    stream.getTracks().forEach((t) => t.stop());
    if (ctx) void ctx.close();
    runs.length = 0;
    open = null;
  };

  // Anything that fails from here must stop the share, or the tab stays shared with nobody listening.
  let listening: AudioContext;
  try {
    listening = await openListener(
      track,
      (chunk) => open?.chunks.push(chunk),
      (made) => {
        ctx = made;
      }
    );
    // "Stop sharing" while that was setting up.
    if (track.readyState === 'ended') throw new Error('Sharing ended');
  } catch {
    stop();
    throw new StanzaListenError('failed');
  }

  poll = window.setInterval(() => {
    if (!opts.isPlaying() || Math.abs(opts.getPlaybackRate() - 1) > 0.001) {
      open = null;
      return;
    }
    const at = listening.currentTime;
    const offset = at - opts.getMediaTime();
    if (open) {
      const recent = open.offsets.slice(-9).map((o) => o.offset);
      const settled = at - open.openedAt >= SETTLE_SEC;
      if (
        settled &&
        recent.length > 0 &&
        Math.abs(offset - median(recent)) > RUN_BREAK_SEC
      )
        open = null;
    }
    if (!open) {
      open = { openedAt: at, offsets: [], chunks: [] };
      runs.push(open);
    }
    open.offsets.push({ at, offset });
  }, POLL_MS);

  track.addEventListener('ended', () => {
    if (!stopped) opts.onEnded();
  });

  return {
    heardSec: () => {
      const s = longestStretch(runs);
      return s ? s.end - s.start : 0;
    },
    heard: () => {
      const stretch = longestStretch(runs);
      if (!stretch) return null;
      // Nothing before the song starts can be filed.
      const startSec = Math.max(0, stretch.start);
      const samples = new Float32Array(
        Math.max(
          0,
          Math.ceil((stretch.end - startSec) * STANZA_LISTEN_SAMPLE_RATE)
        )
      );
      for (const run of stretch.runs) {
        const offset = runOffset(run)!;
        const base = Math.round(
          (offset + CAPTURE_DELAY_SEC + startSec) * STANZA_LISTEN_SAMPLE_RATE
        );
        for (const [frame, mono] of run.chunks) {
          const i = frame - base;
          if (i >= 0 && i + mono.length <= samples.length) samples.set(mono, i);
        }
      }
      return { samples, sampleRate: STANZA_LISTEN_SAMPLE_RATE, startSec };
    },
    stop,
  };
}
