export interface LoadedClickSample {
  buffer: AudioBuffer;
}

/** The click begins where the sound first reaches this share of its peak. */
const CLICK_ONSET_FRACTION = 0.05;

const leadSecByBuffer = new WeakMap<AudioBuffer, number>();

/** Silence before the click in `buffer`, in seconds. Measured once per buffer. */
export function clickLeadSec(buffer: AudioBuffer): number {
  const known = leadSecByBuffer.get(buffer);
  if (known !== undefined) return known;
  const samples = buffer.getChannelData(0);
  let peak = 0;
  for (const s of samples) peak = Math.max(peak, Math.abs(s));
  const first = samples.findIndex((s) => Math.abs(s) >= peak * CLICK_ONSET_FRACTION);
  const leadSec = peak > 0 ? first / buffer.sampleRate : 0;
  leadSecByBuffer.set(buffer, leadSec);
  return leadSec;
}

/**
 * Start a click so it is heard at `when`. Every player of `click.mp3` must use this, not
 * `source.start`: the file opens with 46 ms of silence, so a plain start sounds that much late, and
 * a click pitched up to 1.5x only 31 ms late, which makes the eighths uneven.
 */
export function startClick(source: AudioBufferSourceNode, when: number): void {
  source.start(when, source.buffer ? clickLeadSec(source.buffer) : 0);
}

const clickBufferCache = new Map<string, AudioBuffer>();

export async function loadClickSample(
  context: AudioContext,
  clickUrl: string,
): Promise<LoadedClickSample | null> {
  const cached = clickBufferCache.get(clickUrl);
  if (cached) return { buffer: cached };
  try {
    const response = await fetch(clickUrl);
    const arrayBuffer = await response.arrayBuffer();
    const buffer = await context.decodeAudioData(arrayBuffer);
    clickBufferCache.set(clickUrl, buffer);
    return { buffer };
  } catch {
    return null;
  }
}

export function playClickSampleAt(
  context: AudioContext,
  sample: LoadedClickSample,
  time: number,
  volume: number,
  playbackRate: number = 1,
): AudioBufferSourceNode {
  const startAt = Math.max(time, context.currentTime + 0.002);
  const source = context.createBufferSource();
  source.buffer = sample.buffer;
  source.playbackRate.value = playbackRate;
  const gain = context.createGain();
  gain.gain.setValueAtTime(Math.max(0, Math.min(1, volume)), startAt);
  source.connect(gain);
  gain.connect(context.destination);
  source.onended = () => {
    source.disconnect();
    gain.disconnect();
  };
  startClick(source, startAt);
  return source;
}

