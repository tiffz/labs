import type { SubdivisionType } from './types';

/**
 * A synthesized click for playing over a finished song.
 *
 * `click.mp3` puts its energy at 1-2 kHz for 11 ms, where vocals and snare already are, so at full
 * volume a mixed song hides it. These sit at 2-4 kHz and last longer. Pitch marks beat 1, so the
 * other beats need not be quiet.
 */
interface ClickShape {
  hz: number;
  lengthSec: number;
}

const SHAPES: Record<SubdivisionType, ClickShape> = {
  accent: { hz: 2600, lengthSec: 0.06 },
  quarter: { hz: 2000, lengthSec: 0.045 },
  eighth: { hz: 3200, lengthSec: 0.02 },
  sixteenth: { hz: 3200, lengthSec: 0.02 },
};
const ATTACK_SEC = 0.0005;
const FADE_OUT_SEC = 0.005;
/** Second partial, a fifth up at half strength, so the click is not a pure beep. */
const PARTIAL_RATIO = 1.5;

/** One click, peaking at 1. */
export function renderBrightClick(tier: SubdivisionType, sampleRate: number): Float32Array {
  const { hz, lengthSec } = SHAPES[tier];
  const out = new Float32Array(Math.round(lengthSec * sampleRate));
  let peak = 0;
  for (let i = 0; i < out.length; i += 1) {
    const t = i / sampleRate;
    const w = 2 * Math.PI * hz * t;
    const env =
      Math.min(1, t / ATTACK_SEC) *
      Math.exp(-t / (0.45 * lengthSec)) *
      Math.min(1, (lengthSec - t) / FADE_OUT_SEC);
    out[i] = env * (Math.sin(w) + 0.5 * Math.sin(w * PARTIAL_RATIO));
    peak = Math.max(peak, Math.abs(out[i]!));
  }
  for (let i = 0; i < out.length; i += 1) out[i]! /= peak;
  return out;
}

export function createBrightClicks(ctx: BaseAudioContext): Record<SubdivisionType, AudioBuffer> {
  const make = (tier: SubdivisionType) => {
    const samples = renderBrightClick(tier, ctx.sampleRate);
    const buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate);
    buffer.getChannelData(0).set(samples);
    return buffer;
  };
  return {
    accent: make('accent'),
    quarter: make('quarter'),
    eighth: make('eighth'),
    sixteenth: make('sixteenth'),
  };
}
