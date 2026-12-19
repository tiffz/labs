/**
 * The slice of the Signalsmith Stretch node (MIT, `signalsmith-stretch`) that Labs uses.
 *
 * It is an `AudioWorkletNode` that plays buffers it holds, time-stretched and pitch-shifted
 * independently. In buffer mode it reads ahead and compensates its own latency, so a schedule
 * for context time T is heard at T. That is why Labs uses buffer mode and not a live-input
 * shifter behind a `MediaElementSourceNode`: live input would put the music a block late
 * against the click.
 */
export interface StretchSchedule {
  output?: number;
  active?: boolean;
  input?: number;
  rate?: number;
  semitones?: number;
}

export interface StretchNodeLike {
  connect(destination: AudioNode): unknown;
  disconnect(): void;
  schedule(change: StretchSchedule): unknown;
  addBuffers(
    channels: Float32Array[],
    transfer?: Transferable[]
  ): Promise<unknown>;
  dropBuffers(): Promise<unknown>;
  /** Buffer position the worklet last reported playing. */
  inputTime: number;
}

export type StretchNodeFactory = (
  context: BaseAudioContext
) => Promise<StretchNodeLike>;

/** Covers a slow download. A worklet that crashes on start never answers, so this is its only sign. */
const READY_TIMEOUT_MS = 20_000;

let preloaded: Promise<void> | null = null;

/**
 * Prove that pitch shift works here, ahead of playback. Owners await this before they silence the
 * element, so a failure shows as an error and the song stays audible. It starts a real node: a
 * library that downloads can still fail inside the worklet.
 */
export function preloadStretchLibrary(): Promise<void> {
  preloaded ??= createSignalsmithStretchNode(
    new OfflineAudioContext(2, 1, 44100)
  ).then(
    (node) => node.disconnect(),
    () => {
      preloaded = null;
      throw new Error(
        'Could not load pitch shift. Check your connection and try again.'
      );
    }
  );
  return preloaded;
}

/** Load the library on first use: no transpose, no download. */
export const createSignalsmithStretchNode: StretchNodeFactory = async (
  context
) => {
  const [{ default: SignalsmithStretch }, { default: moduleUrl }] =
    await Promise.all([
      import('signalsmith-stretch'),
      import('signalsmith-stretch?url'),
    ]);
  // Without this the library builds its worklet from its own functions' source text. Minifying
  // renames a variable that text needs, and the production build was silent.
  SignalsmithStretch.moduleUrl = moduleUrl;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const node = await Promise.race([
      SignalsmithStretch(context, {
        // Left unconnected. With 0 inputs the library's idle path reads `undefined.length` and the
        // processor dies.
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('The pitch shift worklet did not start.')),
          READY_TIMEOUT_MS
        );
      }),
    ]);
    return node as unknown as StretchNodeLike;
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Copy a buffer's channels into the node; the copies move across without a second copy. The node
 * counts samples at the context's rate, so a buffer at another rate is resampled first: played as
 * it is, it would change both speed and pitch.
 */
export async function loadBufferIntoStretchNode(
  node: StretchNodeLike,
  buffer: AudioBuffer,
  contextSampleRate: number
): Promise<void> {
  const matched =
    buffer.sampleRate === contextSampleRate
      ? buffer
      : await resample(buffer, contextSampleRate);
  const channels: Float32Array[] = [];
  for (let c = 0; c < matched.numberOfChannels; c++)
    channels.push(matched.getChannelData(c).slice());
  await node.addBuffers(
    channels,
    channels.map((ch) => ch.buffer as ArrayBuffer)
  );
}

async function resample(
  buffer: AudioBuffer,
  sampleRate: number
): Promise<AudioBuffer> {
  const context = new OfflineAudioContext(
    buffer.numberOfChannels,
    Math.max(1, Math.ceil(buffer.duration * sampleRate)),
    sampleRate
  );
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(context.destination);
  source.start(0);
  return context.startRendering();
}
