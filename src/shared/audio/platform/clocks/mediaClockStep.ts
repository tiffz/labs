/**
 * Timing hits ahead of a media clock (Stanza's drums and metronome).
 *
 * Both layers turn "media time now" into audio-clock times for hits up to half a second ahead.
 * That holds only while the media clock keeps step with the audio clock, and in Chrome it often
 * does not:
 *
 * - After a seek or loop wrap the `<audio>` element reads 0.020 s 26 ms later, then barely moves
 *   for 40-70 ms while playback catches up (measured). A hit timed from the first reading sounds
 *   40 ms early.
 * - With the main thread starved (4x CPU throttle), `currentTime` reads 0.000 at the first tick of
 *   playback and 0.39 s 44 ms later (measured): it was stale, not stopped.
 * - A main-thread stall stops every tick for 260-350 ms at 4x throttle. Both clocks move on
 *   together, so nothing is wrong with the timing; the horizon just has to outlast it.
 *
 * `MediaClockTiming` times every queued hit from ONE reference reading, and checks each new reading
 * against it. A seek is `jumped`; a clock that has wandered from the reference is `drifted`, and
 * the caller re-queues from the new reading. The horizon stays full the whole time, so a stall
 * never finds a beat unqueued.
 */

export type MediaClockReading = {
  /** Media time, in seconds of song. */
  mediaTime: number;
  /** AudioContext time read with it. */
  audioTime: number;
  /** Seconds of song per second of audio clock (`playbackRate`). */
  rate: number;
};

/**
 * How far ahead a media-slaved layer schedules in the foreground, in seconds of AUDIO clock. Both
 * layers use this one value so they always queue the same window.
 *
 * It has to outlast a main-thread stall, which stops animation frames and timers alike. A Stanza
 * re-render blocks the main thread for 260-350 ms at 4x CPU throttle (measured); at the old 250 ms
 * a stall just before a beat dropped it on CI. Pause, seek, loop wrap, Beat 1 and speed changes
 * cancel what is queued, so a longer horizon leaves nothing stale sounding.
 */
export const MEDIA_SLAVED_LOOK_AHEAD_SEC = 0.5;

/** Playback never runs backwards; a drop bigger than read jitter is a seek or a loop wrap. */
export const MEDIA_CLOCK_BACKWARD_JUMP_SEC = 0.05;

/**
 * Further ahead than this of where the audio clock says: a forward seek. Smaller leaps are a stale
 * or coarse clock catching up, and are `drifted`.
 */
export const MEDIA_CLOCK_FORWARD_JUMP_SEC = 0.3;

/** A media clock this far from the reference reading has made the queued hits audibly wrong. */
export const MEDIA_CLOCK_DRIFT_TOLERANCE_SEC = 0.015;

export type MediaClockUpdate =
  /** No reference yet: this reading is now it. */
  | { kind: 'fresh' }
  /** The queued hits still line up. */
  | { kind: 'steady' }
  /** A seek or loop wrap: the queued hits belong to the old position. This reading is the reference. */
  | { kind: 'jumped' }
  /**
   * The clock wandered from the reference, or the speed changed. Hits up to media time
   * `soundedUpTo` have started by the old timing; the rest must be re-queued from this reading,
   * which is now the reference.
   */
  | { kind: 'drifted'; soundedUpTo: number };

/** True when `next` is a seek or loop wrap from `previous`, not playback. */
export function isMediaClockJump(previous: MediaClockReading, next: MediaClockReading): boolean {
  const advanced = next.mediaTime - previous.mediaTime;
  const expected = (next.audioTime - previous.audioTime) * previous.rate;
  return advanced < -MEDIA_CLOCK_BACKWARD_JUMP_SEC || advanced - expected > MEDIA_CLOCK_FORWARD_JUMP_SEC;
}

export class MediaClockTiming {
  private last: MediaClockReading | null = null;
  private ref: MediaClockReading | null = null;

  /** Classify `next` and move the reference when the queued hits no longer line up. */
  observe(next: MediaClockReading): MediaClockUpdate {
    const previous = this.last;
    const ref = this.ref;
    this.last = next;
    if (!previous || !ref) {
      this.ref = next;
      return { kind: 'fresh' };
    }
    if (isMediaClockJump(previous, next)) {
      this.ref = next;
      return { kind: 'jumped' };
    }
    const predicted = ref.mediaTime + (next.audioTime - ref.audioTime) * ref.rate;
    if (next.rate !== ref.rate || Math.abs(next.mediaTime - predicted) > MEDIA_CLOCK_DRIFT_TOLERANCE_SEC) {
      this.ref = next;
      return { kind: 'drifted', soundedUpTo: predicted };
    }
    return { kind: 'steady' };
  }

  /** Audio time at which the media clock reaches `mediaTime`, by the reference reading. */
  audioTimeAt(mediaTime: number): number {
    const ref = this.ref;
    if (!ref) return Number.NaN;
    return ref.audioTime + (mediaTime - ref.mediaTime) / ref.rate;
  }

  /** Playback stopped: the next reading starts from scratch. */
  reset(): void {
    this.last = null;
    this.ref = null;
  }
}
