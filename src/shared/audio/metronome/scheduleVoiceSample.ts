import type { VoicePackLoader } from './voicePackLoader';

/**
 * Play one counted sound inside its slot. The pack picks a version short enough to fit. Do not
 * speed a clip up to fit: that raises its pitch, so "one" before "e and a" sounded like a chipmunk.
 */
export function startVoiceClip(
  ctx: AudioContext,
  destination: AudioNode,
  voicePack: VoicePackLoader,
  sampleId: string,
  audioTime: number,
  volume: number,
  slotDurationSec: number,
  trackSource?: (source: AudioBufferSourceNode) => void
): void {
  const maxPlayDur = slotDurationSec * 0.92;
  const buffer = voicePack.getSample(sampleId, maxPlayDur);
  if (!buffer) return;

  const source = ctx.createBufferSource();
  source.buffer = buffer;

  const gain = ctx.createGain();
  const t = Math.max(audioTime, ctx.currentTime);
  gain.gain.setValueAtTime(volume, t);

  const tooLong = buffer.duration > maxPlayDur;
  if (tooLong) {
    gain.gain.setValueAtTime(volume, t + Math.max(0, maxPlayDur - 0.015));
    gain.gain.linearRampToValueAtTime(0, t + maxPlayDur);
  }

  source.connect(gain);
  gain.connect(destination);
  // Release the nodes when the one-shot finishes. Without this, 120 BPM with 16th subdivisions
  // leaves ~8 node pairs per second wired to the output, ~29k an hour.
  source.onended = () => {
    source.disconnect();
    gain.disconnect();
  };

  trackSource?.(source);
  source.start(t);
  if (tooLong) source.stop(t + maxPlayDur);
}

/** Schedule a counting voice clip on an existing AudioContext (rhythm playback path). */
export function scheduleVoiceSampleOnContext(
  ctx: AudioContext,
  voicePack: VoicePackLoader,
  sampleId: string,
  audioTime: number,
  volume: number,
  subdivDurationSec: number,
  trackSource?: (source: AudioBufferSourceNode) => void
): void {
  if (subdivDurationSec < 0.05) return;
  const level = Math.max(0, Math.min(1, volume));
  startVoiceClip(
    ctx,
    ctx.destination,
    voicePack,
    sampleId,
    audioTime,
    level,
    subdivDurationSec,
    trackSource
  );
}
