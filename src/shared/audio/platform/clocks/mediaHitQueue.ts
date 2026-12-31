import {
  MEDIA_CLOCK_LANDING_REACH_SEC,
  MediaClockTiming,
  mediaClockLandingLateBudgetSec,
  type MediaClockObserveOptions,
  type MediaClockReading,
} from './mediaClockStep';

/**
 * How far behind the playhead a hit may still be queued, in seconds of audio clock.
 *
 * Playback often starts on a beat, and the media clock is already past it by the first look:
 * measured in Stanza, `currentTime` reads 23-31 ms one millisecond after the `playing` event. A
 * window starting exactly at the playhead skipped beat 1 every time. At most one hit per sound plays
 * late, so it cannot become the backlog burst `lateNoteGate.ts` exists to prevent.
 */
export const MEDIA_HIT_LATE_SEC = 0.05;

/** Keeps a hit exactly on an edge (one that sounded, a loop end) on one side of it. */
const EDGE_SEC = 1e-6;

/** At its end a player may read this far past the length it gave. */
const END_READ_SEC = 0.05;

/** Where the beats are, in seconds of song. */
export type MediaBeatGrid = { anchorSec: number; beatSec: number };

/** Song seconds, `to` not included. */
export type MediaHitWindow = { from: number; to: number };

export type MediaHitQueueStep = {
  /** Call off every queued hit that has not started: its moment no longer exists. */
  stale: boolean;
  /** Queue the hits in here even though they are late: playback landed on them. */
  owed: MediaHitWindow | null;
  /** Queue the hits in here. */
  due: MediaHitWindow | null;
};

/**
 * What a layer that plays along with a media element queues next. The drums and the click each keep
 * one, fed the same readings, so they sound the same beats at the same times.
 *
 * Hits are queued ahead and timed from one reference reading (`MediaClockTiming`). When the clock
 * leaves it, or the grid moves, the queued hits are `stale` and the window starts again from what has
 * already sounded, so no beat sounds twice and none is lost.
 */
export class MediaHitQueue {
  private readonly timing = new MediaClockTiming();
  private grid: MediaBeatGrid | null = null;
  /** The hits queued by the current timing: song time, or null when there are none. */
  private queued: MediaHitWindow | null = null;
  private replaced = false;

  /** Look at the clock. The caller must queue both windows before it looks again. */
  next(
    reading: MediaClockReading,
    grid: MediaBeatGrid,
    {
      lookAheadSec,
      songEndSec = Number.NaN,
      ...observe
    }: MediaClockObserveOptions & {
      lookAheadSec: number;
      /** Where the song stops, when the player knows. */
      songEndSec?: number;
    }
  ): MediaHitQueueStep {
    const { mediaTime, audioTime, rate } = reading;
    const old = this.grid;
    const moved =
      old !== null &&
      (old.anchorSec !== grid.anchorSec || old.beatSec !== grid.beatSec);
    // Chords and charts work their song time out from the tempo, so a new tempo moves it. A small
    // move passes for clock jitter, which would keep the old timing.
    if (moved && observe.trustFrozen && old.beatSec !== grid.beatSec)
      this.timing.reset();
    this.grid = { ...grid };
    const queued = this.queued;
    const update = this.timing.observe(reading, observe);
    const oldest = mediaTime - MEDIA_HIT_LATE_SEC * rate;
    // A hit on the loop end is the next pass's, and would sound beside its beat 1. One at the song's
    // end or past it has no music. A song that plays on past the length it gave has no known end.
    const songEnds = songEndSec > 0 && mediaTime < songEndSec + END_READ_SEC;
    const end =
      Math.min(
        observe.loop?.end ?? Number.POSITIVE_INFINITY,
        songEnds ? songEndSec : Number.POSITIVE_INFINITY
      ) - EDGE_SEC;

    let start = queued?.from ?? oldest;
    let from = queued?.to ?? oldest;
    let owed: MediaHitWindow | null = null;
    let stale = update.kind !== 'steady' && update.kind !== 'fresh';
    if (update.kind === 'held') {
      this.queued = null;
      return { stale, owed, due: null };
    }
    if (update.kind === 'jumped') start = from = oldest;
    else if (update.kind === 'resumed') {
      start = from = Math.max(update.owedFrom, oldest);
      // The hit the jump landed on, later than a normal one may be. Only that one: everything since
      // would fire on the same sample.
      const latest =
        mediaTime - mediaClockLandingLateBudgetSec(grid.beatSec / rate) * rate;
      const window = {
        from: Math.max(update.owedFrom, latest),
        to: Math.min(
          from,
          end,
          update.owedFrom + 2 * MEDIA_CLOCK_LANDING_REACH_SEC * rate
        ),
      };
      if (window.from < window.to) owed = window;
      // Nothing else late beside the beat it landed on: they would sound as one.
      const beat =
        grid.anchorSec +
        Math.ceil((window.from - grid.anchorSec) / grid.beatSec) * grid.beatSec;
      if (beat < window.to) from = Math.max(from, mediaTime);
    } else if (queued) {
      const replace = moved || this.replaced;
      if (replace || update.kind === 'drifted') {
        stale = true;
        // Hits up to and AT this moment started by the old timing. (Measured: two frames read the
        // same audio time while the media clock moved 22 ms, and beat 1, queued "now" by the first,
        // played twice.) Nothing past the look-ahead was queued.
        let sounded = mediaTime + EDGE_SEC;
        if (update.kind !== 'fresh') {
          const reached =
            EDGE_SEC +
            (update.kind === 'drifted'
              ? update.soundedUpTo
              : this.timing.mediaTimeAt(audioTime));
          // Never back: what an earlier timing sounded has sounded, wherever this one says it is.
          sounded = Math.max(queued.from, Math.min(queued.to, reached));
          if (moved) {
            const near = MEDIA_HIT_LATE_SEC * rate;
            const beatsBy = (song: number) =>
              (song - old.anchorSec) / old.beatSec;
            const carried = grid.anchorSec + beatsBy(sounded) * grid.beatSec;
            const lastBeat =
              old.anchorSec + Math.floor(beatsBy(reached)) * old.beatSec;
            // A grid that moves a little, as in a drag, carries what has sounded with it. One that
            // jumps, or outruns the song, starts clear of the beat that just sounded.
            sounded =
              Math.abs(carried - reached) < near
                ? carried
                : Math.max(reached, lastBeat + near);
          }
        }
        start = from = sounded;
      }
      // A skip or a long stall must not fire everything it passed on the same sample.
      from = Math.max(from, oldest);
    }
    this.replaced = false;

    // The horizon is audio clock: at 0.5x it covers half as much song.
    const to = Math.min(mediaTime + lookAheadSec * rate + EDGE_SEC, end);
    this.queued = { from: start, to: Math.max(from, to) };
    return { stale, owed, due: from < to ? { from, to } : null };
  }

  /** The sounds queued are the wrong ones, in the right places: the next look replaces them. */
  replace(): void {
    this.replaced = true;
  }

  /** Audio time of a moment of the song; NaN while there is nothing to time it by. */
  audioTimeAt(mediaTime: number): number {
    return this.timing.audioTimeAt(mediaTime);
  }

  /** Playback stopped. The caller calls off what is queued. */
  reset(): void {
    this.timing.reset();
    this.grid = null;
    this.queued = null;
    this.replaced = false;
  }
}
