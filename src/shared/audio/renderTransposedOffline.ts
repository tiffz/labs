import {
  createSignalsmithStretchNode,
  loadBufferIntoStretchNode,
  type StretchNodeFactory,
} from './stretchNode';

export interface TransposedOfflineTrack {
  buffer: AudioBuffer;
  gain: number;
}

/**
 * Render tracks mixed at `playbackRate` (tempo) and `transposeSemitones` (pitch), independently.
 * The output lasts `longest / playbackRate`, so an export matches what the practice view played.
 */
export async function renderTransposedOffline(params: {
  tracks: TransposedOfflineTrack[];
  playbackRate: number;
  transposeSemitones: number;
  channels: number;
  createNode?: StretchNodeFactory;
}): Promise<AudioBuffer> {
  const { tracks, transposeSemitones, channels } = params;
  const createNode = params.createNode ?? createSignalsmithStretchNode;
  const playbackRate = Math.max(0.01, params.playbackRate);
  if (tracks.length === 0) throw new Error('Nothing to render.');
  const sampleRate = tracks[0]!.buffer.sampleRate;
  const longest = Math.max(...tracks.map((t) => t.buffer.duration));
  const frameCount = Math.max(
    1,
    Math.ceil((longest / playbackRate) * sampleRate)
  );
  const ctx = new OfflineAudioContext(channels, frameCount, sampleRate);
  const untouched = playbackRate === 1 && transposeSemitones === 0;

  for (const track of tracks) {
    const gain = ctx.createGain();
    gain.gain.value = track.gain;
    gain.connect(ctx.destination);
    if (untouched) {
      const source = ctx.createBufferSource();
      source.buffer = track.buffer;
      source.connect(gain);
      source.start(0);
      continue;
    }
    const node = await createNode(ctx);
    await loadBufferIntoStretchNode(node, track.buffer, sampleRate);
    node.connect(gain);
    node.schedule({
      active: true,
      output: 0,
      input: 0,
      rate: playbackRate,
      semitones: transposeSemitones,
    });
  }
  return ctx.startRendering();
}
