/** Lead time before the first scheduled hit (matches rhythmPlayer startup). */
export const PLAYBACK_SCHEDULE_LEAD_MS = 50;

/** Seconds per sixteenth note at the given BPM (quarter note = beat). */
export function secPerSixteenthAtBpm(bpm: number): number {
  const safeBpm = Number.isFinite(bpm) && bpm > 0 ? bpm : 80;
  return 60 / safeBpm / 4;
}

/** Map a performance.now() target to an AudioContext timeline (works across contexts). */
export function perfMsToAudioContextTime(ctx: AudioContext, targetPerfMs: number): number {
  return ctx.currentTime + (targetPerfMs - performance.now()) / 1000;
}

/** Further apart than this and the audio clock stalled; closer is only jitter between two readings. */
const CLOCK_STALL_SEC = 0.05;

/**
 * `perfMsToAudioContextTime` with one reading of the two clocks for a whole play. The audio clock
 * steps in blocks, so converting afresh for each measure moved every chord by up to 8 ms (measured
 * on CI) against clicks that count from a single start.
 */
export class SteadyAudioClock {
  /** Audio time minus performance time, in seconds. Null before `sync`. */
  private offsetSec: number | null = null;

  sync(ctx: AudioContext): void {
    this.offsetSec = perfMsToAudioContextTime(ctx, 0);
  }

  /** Audio time of `perfMs`, and how far a stalled clock moved the mapping since the last call. */
  audioTimeAt(ctx: AudioContext, perfMs: number): { time: number; shiftSec: number } {
    const live = perfMsToAudioContextTime(ctx, 0);
    const before = this.offsetSec ?? live;
    const offset = Math.abs(live - before) > CLOCK_STALL_SEC ? live : before;
    this.offsetSec = offset;
    return { time: offset + perfMs / 1000, shiftSec: offset - before };
  }
}
