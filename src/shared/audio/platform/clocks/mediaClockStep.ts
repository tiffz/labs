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
 * - Before playback starts, and while a seek or loop wrap is still `seeking`, `currentTime` reads
 *   the start position and does not move. The music comes back 30-400 ms later (measured on a loop
 *   wrap); a hit timed from the frozen reading sounded that much early, so beat 1 of every looped
 *   pass landed 30-110 ms ahead of the music.
 *
 * `MediaClockTiming` times every queued hit from ONE reference reading, and checks each new reading
 * against it. A seek is `jumped`; a clock that has wandered from the reference is `drifted`, and
 * the caller re-queues from the new reading. The horizon stays full the whole time, so a stall
 * never finds a beat unqueued. After a loop wrap, until the clock moves, the reference is a guess at
 * when it will; it is re-timed as `drifted` like any other.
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

/** A reading that has moved less than this since the clock started or landed is still frozen. */
export const MEDIA_CLOCK_MOTION_EPS_SEC = 0.0005;

/**
 * How long after a jump back's first frozen reading to guess the music resumes. `play()` to the
 * music took 33-47 ms (measured on a real song); a seek takes longer, and the guess is pushed back
 * frame by frame while the clock stays frozen. Hits are re-timed from the clock once it moves.
 */
export const MEDIA_CLOCK_START_LATENCY_SEC = 0.04;

/**
 * A clock still frozen now cannot move before about the next frame. A seek's frozen spell ran
 * 90-400 ms (measured), so a guess that has passed is pushed to here, frame by frame.
 */
export const MEDIA_CLOCK_FROZEN_MARGIN_SEC = 0.02;

/**
 * How late a loop's beat 1 may still sound once the clock moves after the wrap. A re-render can
 * hold up every frame while the music resumes (measured: no frame for 130 ms across a wrap, dev
 * build), so the first reading that moves may be well past it. Played late it marks the downbeat;
 * dropped, every pass starts on beat 2.
 */
export const MEDIA_CLOCK_LANDING_LATE_BUDGET_SEC = 0.15;

export type MediaClockUpdate =
  /** No reference yet: this reading is it. */
  | { kind: 'fresh' }
  /** The queued hits still line up. */
  | { kind: 'steady' }
  /**
   * A seek or loop wrap: the queued hits belong to the old position. A jump back times hits from a
   * guess until the clock moves; see `land`.
   */
  | { kind: 'jumped' }
  /**
   * The clock wandered from the reference, the speed changed, or a frozen clock moved or stayed
   * frozen past the guess. Hits up to media time `soundedUpTo` have started by the old timing; the
   * rest must be re-queued from the new reference.
   *
   * `owedFrom` is set when the clock has just moved for the first time since a jump back landed
   * there: hits from that media time that have not sounded are owed, up to
   * `MEDIA_CLOCK_LANDING_LATE_BUDGET_SEC` late.
   */
  | { kind: 'drifted'; soundedUpTo: number; owedFrom?: number };

/** True when `next` is a seek or loop wrap from `previous`, not playback. */
export function isMediaClockJump(
  previous: MediaClockReading,
  next: MediaClockReading
): boolean {
  const advanced = next.mediaTime - previous.mediaTime;
  const expected = (next.audioTime - previous.audioTime) * previous.rate;
  return (
    advanced < -MEDIA_CLOCK_BACKWARD_JUMP_SEC ||
    advanced - expected > MEDIA_CLOCK_FORWARD_JUMP_SEC
  );
}

export type MediaClockObserveOptions = {
  /**
   * Take a frozen reading after a jump at its word. For a hidden tab, which ticks about once a
   * second: a guess cannot be re-timed before it sounds, and the reading is as good as any.
   */
  trustFrozen?: boolean;
};

export class MediaClockTiming {
  private last: MediaClockReading | null = null;
  private ref: MediaClockReading | null = null;
  /**
   * Where a jump back landed, while the clock has not moved from it. The reference is then a guess
   * at when it will, and hits from this position are owed.
   */
  private landing: MediaClockReading | null = null;

  /** Classify `next` and move the reference when the queued hits no longer line up. */
  observe(
    next: MediaClockReading,
    { trustFrozen = false }: MediaClockObserveOptions = {}
  ): MediaClockUpdate {
    const previous = this.last;
    const ref = this.ref;
    this.last = next;
    if (!previous || !ref) {
      this.ref = next;
      return { kind: 'fresh' };
    }
    if (isMediaClockJump(previous, next)) {
      // A jump back lands frozen: a loop wrap or a rewind reads the target while it seeks. Forward,
      // it may be a stale clock catching up (measured: 0.000, then 0.39 s 44 ms later), already
      // moving.
      const lands = !trustFrozen && next.mediaTime < previous.mediaTime;
      this.landing = lands ? next : null;
      this.ref = lands
        ? { ...next, audioTime: next.audioTime + MEDIA_CLOCK_START_LATENCY_SEC }
        : next;
      return { kind: 'jumped' };
    }
    const predicted =
      ref.mediaTime + (next.audioTime - ref.audioTime) * ref.rate;
    const landing = this.landing;
    if (landing) {
      if (next.mediaTime - landing.mediaTime > MEDIA_CLOCK_MOTION_EPS_SEC) {
        // Moving: the clock itself now says when the music plays.
        this.landing = null;
        this.ref = next;
        return {
          kind: 'drifted',
          soundedUpTo: predicted,
          owedFrom: landing.mediaTime,
        };
      }
      // Still frozen. Once the guess has passed, beat 1 has sounded by it: pushing the guess later
      // would owe it again, and it played twice (measured, after a frame gap).
      // A speed change still re-times what follows the guess, from the guess.
      if (next.audioTime >= ref.audioTime) {
        if (next.rate === ref.rate) return { kind: 'steady' };
        this.ref = { ...ref, rate: next.rate };
        return { kind: 'drifted', soundedUpTo: predicted };
      }
      // The music cannot resume before about the next frame.
      const guess = Math.max(
        landing.audioTime + MEDIA_CLOCK_START_LATENCY_SEC,
        next.audioTime + MEDIA_CLOCK_FROZEN_MARGIN_SEC
      );
      if (guess === ref.audioTime && next.rate === ref.rate)
        return { kind: 'steady' };
      this.ref = {
        mediaTime: landing.mediaTime,
        audioTime: guess,
        rate: next.rate,
      };
      return { kind: 'drifted', soundedUpTo: predicted };
    }
    if (
      next.rate !== ref.rate ||
      Math.abs(next.mediaTime - predicted) > MEDIA_CLOCK_DRIFT_TOLERANCE_SEC
    ) {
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
    this.landing = null;
  }
}
