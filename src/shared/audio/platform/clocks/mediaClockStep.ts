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
 * - While a seek or loop wrap is still `seeking`, `currentTime` reads the target and does not move.
 *   The music comes back 30-400 ms later (measured).
 * - The first motion after that is not playback either. The clock creeps up to 43 ms, in one go or in
 *   several with stalls between them, often at full speed, then waits for the music to catch up, and
 *   from then on keeps step (measured on a Mac and on CI). Beat 1 of a loop pass timed from the
 *   landing, the creep or a guess sounded up to 112 ms ahead of the music.
 *
 * `MediaClockTiming` times every queued hit from ONE reference reading, and checks each new reading
 * against it. A seek forward is `jumped`; a clock that has wandered from the reference is `drifted`,
 * and the caller re-queues from the new reading. The horizon stays full the whole time, so a stall
 * never finds a beat unqueued. A jump back is `held`: there is no reference, and nothing may be
 * queued, until the clock has proved it is running. Then it is `resumed`, and the beat it landed on
 * is owed: a little late, never early and never dropped.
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

/**
 * This far past the landing the clock is playing: the creep never got past 43 ms (measured). Only the
 * distance can tell. A creep can stall and start again, and keep step with the audio clock for a
 * whole frame: releasing on motion after a stall put beat 1 32-40 ms early on CI.
 */
export const MEDIA_CLOCK_CREEP_MAX_SEC = 0.06;

/** Less motion than this is a clock still frozen at the start position. */
const START_MOTION_SEC = 0.001;

/** How far either side of a landing a beat still counts as the one it landed on. */
export const MEDIA_CLOCK_LANDING_REACH_SEC = 0.05;

/**
 * How late, on the audio clock, the beat a jump back landed on may still sound. A late beat 1 is
 * wanted over a missing one, so it may be late until the next beat is due, and by 0.45 s at fast
 * tempos. Measured on a slow CI runner: no frame for 467 ms after a wrap (run 50382786943).
 */
export function mediaClockLandingLateBudgetSec(beatSec: number): number {
  return Math.max(0.45, beatSec);
}

export type MediaClockUpdate =
  /** No reference yet: this reading is it. */
  | { kind: 'fresh' }
  /** The queued hits still line up. */
  | { kind: 'steady' }
  /** A seek: the queued hits belong to the old position. */
  | { kind: 'jumped' }
  /**
   * A jump back landed and the clock is not playing yet. Drop the queued hits and queue none:
   * `audioTimeAt` has no answer.
   */
  | { kind: 'held' }
  /**
   * The clock is playing again after `held`. Queue from here, and play the beat at or just after
   * media time `owedFrom` even if it is up to `mediaClockLandingLateBudgetSec` late.
   */
  | { kind: 'resumed'; owedFrom: number }
  /**
   * The clock wandered from the reference, or the speed changed. Hits up to media time
   * `soundedUpTo` have started by the old timing; the rest must be re-queued from the new reference.
   */
  | { kind: 'drifted'; soundedUpTo: number };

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

/** Where a loop wraps (`end`) and the media time it seeks to (`start`). */
export type MediaLoopBounds = { start: number; end: number };

/** Past a beat that sounded, so that one exactly there is not owed again. */
const SOUNDED_MARGIN_SEC = 0.001;

export type MediaClockObserveOptions = {
  /**
   * Take a frozen reading after a jump at its word. For a hidden tab, which ticks about once a
   * second: holding until the next tick would leave a second of silence.
   */
  trustFrozen?: boolean;
  /**
   * The caller knows the clock is not playing yet: the element says `seeking`, or playback only just
   * started. Hold until it proves it runs, as after a jump back.
   */
  landed?: boolean;
  /**
   * The player says it is loading, so its clock is held. A jump ahead needs this: unlike a jump
   * back, nothing in the readings tells it from a stale clock catching up. Once loading is over the
   * music plays, so the first motion releases the hold.
   */
  loading?: boolean;
  /**
   * Play was just pressed. When this is the first reading, hold while the clock is frozen at the
   * start, then owe the beat it started on from the first motion. A plain start is trusted from
   * there: holding for the creep as well would put every beat 1 about 65 ms late.
   */
  starting?: boolean;
  /** The loop playback is in, or null when it does not loop. */
  loop?: MediaLoopBounds | null;
};

export class MediaClockTiming {
  private last: MediaClockReading | null = null;
  private ref: MediaClockReading | null = null;
  /** Where a jump back landed, while the clock has not proved it is playing. */
  private landing: MediaClockReading | null = null;
  /** How far past `landing` the clock must be to count as playing. */
  private landingCreepSec = MEDIA_CLOCK_CREEP_MAX_SEC;
  /** Set while a stall in place holds the clock: beats up to here have already sounded. */
  private soundedUpTo: number | null = null;

  /**
   * Media time of the last reading before a reset, or Infinity when the reset cut a hold short.
   * Playback that comes back below it has jumped back: a song that loops fires `ended`, which stops
   * the layers between passes, and the clock creeps after that seek like any other.
   */
  private stoppedAt: number | null = null;

  /** Classify `next` and move the reference when the queued hits no longer line up. */
  observe(
    next: MediaClockReading,
    {
      trustFrozen = false,
      landed = false,
      loading = false,
      starting = false,
      loop = null,
    }: MediaClockObserveOptions = {}
  ): MediaClockUpdate {
    const previous = this.last;
    const ref = this.ref;
    this.last = next;
    if (landed && !trustFrozen) return this.land(next);
    if (loading && !trustFrozen) return this.load(previous, next);
    if (!previous || (!ref && !this.landing)) {
      const stoppedAt = this.stoppedAt;
      this.stoppedAt = null;
      if (
        !trustFrozen &&
        stoppedAt !== null &&
        next.mediaTime < stoppedAt - MEDIA_CLOCK_BACKWARD_JUMP_SEC
      )
        return this.land(next);
      if (starting && !trustFrozen) return this.land(next, START_MOTION_SEC);
      this.ref = next;
      return { kind: 'fresh' };
    }
    if (isMediaClockJump(previous, next)) {
      // A jump back lands frozen: a loop wrap or a rewind reads the target while it seeks. Forward,
      // it may be a stale clock catching up (measured: 0.000, then 0.39 s 44 ms later), already
      // moving.
      if (!trustFrozen && next.mediaTime < previous.mediaTime) {
        this.land(next);
        if (!loop || next.mediaTime <= loop.start) return { kind: 'held' };
        // No frame may have run until well into a new pass. If enough time went by to finish the old
        // pass and play this much of the new one, playback landed on the loop start.
        const played = (next.audioTime - previous.audioTime) * previous.rate;
        const oldPass = Math.max(0, loop.end - previous.mediaTime);
        if (
          played - oldPass <
          next.mediaTime - loop.start - MEDIA_CLOCK_LANDING_REACH_SEC
        )
          return { kind: 'held' };
        this.land({ ...next, mediaTime: loop.start });
        return this.observeLanding(next);
      }
      // At a start the same leap is the frozen clock catching up: the beat it began on is still owed.
      if (this.landing && this.landingCreepSec === START_MOTION_SEC)
        return this.observeLanding(next);
      this.landing = null;
      this.ref = next;
      return { kind: 'jumped' };
    }
    if (this.landing || !ref) return this.observeLanding(next);
    const predicted = this.mediaTimeAt(next.audioTime);
    if (
      next.rate !== ref.rate ||
      Math.abs(next.mediaTime - predicted) > MEDIA_CLOCK_DRIFT_TOLERANCE_SEC
    ) {
      this.ref = next;
      return { kind: 'drifted', soundedUpTo: predicted };
    }
    return { kind: 'steady' };
  }

  /** The player loads. After a jump the beat it lands on is owed; after a stall in place it is not. */
  private load(
    previous: MediaClockReading | null,
    next: MediaClockReading
  ): MediaClockUpdate {
    const jumped = previous !== null && isMediaClockJump(previous, next);
    // YouTube's new time can show a frame before it says it plays (measured). Playback still began
    // where the load did: landing here instead lost beat 1.
    if (this.landing && !jumped && next.mediaTime >= this.landing.mediaTime) {
      this.landingCreepSec = START_MOTION_SEC;
      return { kind: 'held' };
    }
    let soundedUpTo = jumped ? null : this.soundedUpTo;
    if (this.ref && previous && !jumped) {
      const { mediaTime, audioTime, rate } = this.ref;
      const reached = (at: number) => mediaTime + (at - audioTime) * rate;
      // Nothing past the last frame's look-ahead was queued, however long ago that frame was.
      soundedUpTo = Math.min(
        reached(next.audioTime),
        reached(previous.audioTime) + MEDIA_SLAVED_LOOK_AHEAD_SEC * rate
      );
      // A short seek ahead: too small a leap to be a jump, but nothing there has sounded.
      if (
        next.mediaTime - reached(next.audioTime) >
        MEDIA_CLOCK_LANDING_REACH_SEC * rate
      )
        soundedUpTo = null;
    }
    this.land(next, START_MOTION_SEC);
    this.soundedUpTo = soundedUpTo;
    return { kind: 'held' };
  }

  private land(
    at: MediaClockReading,
    creepSec = MEDIA_CLOCK_CREEP_MAX_SEC
  ): MediaClockUpdate {
    this.landing = at;
    this.landingCreepSec = creepSec;
    this.soundedUpTo = null;
    this.ref = null;
    return { kind: 'held' };
  }

  private observeLanding(next: MediaClockReading): MediaClockUpdate {
    const landing = this.landing;
    if (!landing) return { kind: 'held' };
    const past = (next.mediaTime - landing.mediaTime) / next.rate;
    if (past <= this.landingCreepSec) return { kind: 'held' };
    const soundedUpTo = this.soundedUpTo;
    this.landing = null;
    this.soundedUpTo = null;
    this.ref = next;
    return {
      kind: 'resumed',
      owedFrom:
        soundedUpTo === null
          ? landing.mediaTime - MEDIA_CLOCK_LANDING_REACH_SEC * next.rate
          : soundedUpTo + SOUNDED_MARGIN_SEC,
    };
  }

  /** Audio time at which the media clock reaches `mediaTime`; NaN while `held`. */
  audioTimeAt(mediaTime: number): number {
    const ref = this.ref;
    if (!ref) return Number.NaN;
    return ref.audioTime + (mediaTime - ref.mediaTime) / ref.rate;
  }

  /** The media time `audioTimeAt` puts at `audioTime`; NaN while `held`. */
  mediaTimeAt(audioTime: number): number {
    const ref = this.ref;
    if (!ref) return Number.NaN;
    return ref.mediaTime + (audioTime - ref.audioTime) * ref.rate;
  }

  /** Playback stopped: the next reading starts from scratch, or is held if it is further back. */
  reset(): void {
    // Two resets can come before the next reading; the second must not forget where it stopped.
    if (this.landing) this.stoppedAt = Number.POSITIVE_INFINITY;
    else if (this.last) this.stoppedAt = this.last.mediaTime;
    this.last = null;
    this.ref = null;
    this.landing = null;
    this.soundedUpTo = null;
  }
}
