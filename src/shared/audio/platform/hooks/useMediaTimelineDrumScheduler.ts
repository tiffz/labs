import type { DrumScheduler } from '../../../components/music/DrumAccompaniment';
import type { TimeSignature } from '../../../rhythm/types';
import {
  labsPlaybackSafeCall,
  labsPlaybackSafeCallAsync,
} from '../../../utils/labsPlaybackSafeCall';
import { createDrumAudioPlayer } from '../players/createDrumAudioPlayer';
import {
  MEDIA_CLOCK_LANDING_REACH_SEC,
  MEDIA_SLAVED_LOOK_AHEAD_SEC,
  MediaClockTiming,
  MediaTimelineClock,
  mediaClockLandingLateBudgetSec,
  type MediaLoopBounds,
} from '../clocks';
import type { DrumSchedulerCallback } from '../scheduling/scheduleDrumPatternWindow';
import { DRUM_SAMPLE_URLS } from '../../drumSampleUrls';

export type MediaTimelineDrumSchedulerOptions = {
  bpm: number;
  timeSignature: TimeSignature;
  anchorMediaTime: number;
  getMediaTime: () => number;
  /**
   * Speed the media plays at (`HTMLMediaElement.playbackRate`). At 0.5x a second of song takes two
   * seconds of audio clock. Omitted means 1.
   */
  getPlaybackRate?: () => number;
  /** True while the player loads and holds its clock still. Omitted means never. */
  isMediaLoading?: () => boolean;
  isPlaying: boolean;
  /**
   * The loop playback is in, or null when it does not loop. A hit at or past its end belongs to the next pass: it would sound beside that pass's beat 1, which is
   * queued after the wrap lands. Omitted means no loop.
   */
  getLoopEnd?: (mediaTime: number) => MediaLoopBounds | null;
};

/** Playback speed, or 1 when the host cannot say. */
function readPlaybackRate(opts: MediaTimelineDrumSchedulerOptions): number {
  const rate = opts.getPlaybackRate?.();
  return rate != null && Number.isFinite(rate) && rate > 0 ? rate : 1;
}

/**
 * Hidden-tab horizon, in SECONDS. A background tab pauses rAF entirely and throttles timers to
 * roughly 1 Hz, so a hidden tick has to schedule far enough ahead that audio never gaps before the
 * next wakeup. Matches `CHART_BACKGROUND_LOOK_AHEAD_SEC`.
 */
const BACKGROUND_LOOK_AHEAD_SEC = 4.0;

/** Timer cadence for the hidden-tab driver; the browser throttles this to ~1 Hz when hidden. */
const BACKGROUND_TICK_INTERVAL_MS = 500;

/**
 * How far the first tick of a playback reaches back for a beat the playhead has just passed.
 *
 * Playback often starts on a beat, and the media clock is already past it by the first tick:
 * measured in Stanza, `currentTime` reads 23-31 ms one millisecond after the `playing` event. A
 * window starting exactly at the playhead skipped beat 1 every time. Matches the metronome's late
 * budget. At most one hit per sound plays late, so it cannot become the backlog burst
 * `lateNoteGate.ts` exists to prevent.
 */
const FIRST_TICK_REACH_BACK_SEC = 0.05;

/** Puts a window's start just past a beat that has already sounded, so it is not queued again. */
const SOUNDED_BEAT_EPSILON = 1e-6;

/**
 * DrumScheduler for media-slaved hosts (Stanza). Invokes DrumAccompaniment callback with
 * beat windows derived from media timeline + look-ahead.
 *
 * Keeps playing while the tab is hidden. Previously this was driven by `requestAnimationFrame`
 * alone, which a background tab pauses — so switching tabs silenced the drum layer while the
 * `<audio>` element carried on, and the two came back out of step. Putting on a practice track and
 * multitasking is a core use case, so a timer drives the hidden case with a wider horizon.
 */
export type MediaTimelineDrumScheduler = DrumScheduler & {
  /**
   * Playback is starting: tick from now, without waiting for the host to render `isPlaying`. That
   * render can outlast the start of beat 1. Call from the media `play` event.
   */
  cue(): void;
  /** The cue is over: the host rendered `isPlaying`, or playback stopped before it could. */
  uncue(): void;
  /**
   * The player just reported a change: read its clock now, not on the next frame. A slow page can
   * take 160 ms to draw one, and beat 1 is late by all of it. Does nothing while stopped.
   */
  tickNow(): void;
  /** Re-evaluate `opts.isPlaying` and start or stop the driver. Call after mutating `opts`. */
  syncPlayback(): void;
  /** Release the AudioContext and decoded samples. MUST be called on unmount. */
  destroy(): void;
  /** True once every sample is decoded, so a play can start at once. */
  isReady(): boolean;
  /**
   * Start decoding every sample (once) and resolve when done. Beats the playhead has passed by
   * then are skipped, so a host should wait for this before starting the media clock.
   */
  whenReady(): Promise<void>;
};

export function createMediaTimelineDrumScheduler(
  opts: MediaTimelineDrumSchedulerOptions
): MediaTimelineDrumScheduler {
  const player = createDrumAudioPlayer({ includeClick: false });
  let storedCallback: DrumSchedulerCallback | null = null;
  let raf = 0;
  let backgroundTimer = 0;
  /** Ticking ahead of `opts.isPlaying`; see `cue`. */
  let cued = false;
  const playing = (): boolean => opts.isPlaying || cued;
  /**
   * Beat up to which hits are queued, or null when nothing is: the next tick reaches back from the
   * playhead. Not -1: a beat before 0 is a real position when Beat 1 is ahead of the playhead.
   */
  let scheduledUpToBeat: number | null = null;
  /** The media-clock reading every queued hit is timed from; tells a seek or drift from playback. */
  const timing = new MediaClockTiming();
  /** The grid the queued hits were placed on. */
  let lastGrid: { bpm: number; anchor: number } | null = null;
  /** Resolves once every sample is decoded, so the tick never awaits a load. */
  let assetsReady: Promise<void> | null = null;
  let assetsDecoded = false;

  const clock = () =>
    new MediaTimelineClock({
      bpm: opts.bpm,
      timeSignature: opts.timeSignature,
      anchorMediaTime: opts.anchorMediaTime,
      getMediaTime: opts.getMediaTime,
    });

  /**
   * Warm every sample once, up front.
   *
   * The tick used to `await player.ensureReady()` inline, which triggered a fetch + decode of every
   * sample on the first frame. Until those resolved, `playNowIfReady` dropped each hit silently and
   * `scheduledUpToBeat` advanced anyway — so the opening beats were lost with no retry. That is the
   * "drums are muted at the start" report.
   */
  const warmAssets = (): Promise<void> => {
    assetsReady ??= labsPlaybackSafeCallAsync(
      'drum scheduler warm assets',
      async () => {
        await player.ensureReady();
        // One batch, not one call per sound. `loadSound` used to ignore its arguments and reload the
        // whole set, so N sounds meant N x N decodes.
        await player.underlying.loadAdditionalSounds({ ...DRUM_SAMPLE_URLS });
        assetsDecoded = true;
      }
    ).then(() => undefined);
    return assetsReady;
  };

  const runTick = (): void => {
    if (
      !storedCallback ||
      !playing() ||
      !(opts.bpm > 0) ||
      !Number.isFinite(opts.bpm)
    )
      return;
    const ctx = player.getAudioContext();
    // Assets are warmed before the loop starts; if they are somehow not ready yet, skip this tick
    // WITHOUT advancing `scheduledUpToBeat`, so the beats are scheduled on a later tick instead of
    // being silently dropped.
    if (!ctx || !player.isReady()) return;

    labsPlaybackSafeCall('drum scheduler callback', () => {
      const mediaTime = opts.getMediaTime();
      const audioTime = ctx.currentTime;
      const rate = readPlaybackRate(opts);
      const clockInstance = clock();
      const beatIndex = clockInstance.mediaTimeToBeatIndex(mediaTime);
      const beatStart = clockInstance.beatIndexToMediaTime(beatIndex);
      const period = 60 / opts.bpm;
      const frac =
        mediaTime - beatStart > 0 ? (mediaTime - beatStart) / period : 0;
      const currentBeat = beatIndex + frac;

      const reachBack = FIRST_TICK_REACH_BACK_SEC / period;
      const hidden = typeof document !== 'undefined' && document.hidden;
      const loop = opts.getLoopEnd?.(mediaTime) ?? null;
      const update = timing.observe(
        { mediaTime, audioTime, rate },
        {
          trustFrozen: hidden,
          starting: cued,
          loading: opts.isMediaLoading?.(),
          loop,
        }
      );
      const regridded =
        lastGrid !== null &&
        (lastGrid.bpm !== opts.bpm || lastGrid.anchor !== opts.anchorMediaTime);
      lastGrid = { bpm: opts.bpm, anchor: opts.anchorMediaTime };
      // The hits queued ahead were timed for a moment that no longer exists. Drop the ones that have
      // not started; ones already sounding ring out.
      if (update.kind === 'held') {
        player.cancelPending();
        scheduledUpToBeat = null;
        return;
      }
      if (update.kind === 'jumped' || update.kind === 'resumed') {
        player.cancelPending();
        // A seek reaches back for the beat it lands on, as a fresh start does, but never past what is
        // owed: after a stall in place, the beat before that has sounded.
        scheduledUpToBeat =
          update.kind === 'resumed'
            ? Math.max(
                (update.owedFrom - opts.anchorMediaTime) / period,
                currentBeat - reachBack
              )
            : null;
      } else if (regridded) {
        player.cancelPending();
        // Beat 1 or BPM moved: carry on from the playhead; the beat just passed has sounded.
        scheduledUpToBeat = currentBeat;
      } else if (update.kind === 'drifted') {
        player.cancelPending();
        // Beats up to and AT `soundedUpTo` started by the old timing; re-queue only the ones after.
        // (Windows include their start: measured, two frames read the same audio time while the
        // media clock moved 22 ms, and beat 1, queued "now" by the first, played twice.) When the
        // clock ran ahead instead, reach back as far as a fresh start would.
        const soundedBeat =
          currentBeat + (update.soundedUpTo - mediaTime) / period;
        scheduledUpToBeat = Math.max(
          soundedBeat + SOUNDED_BEAT_EPSILON,
          currentBeat - reachBack
        );
      }

      const horizonSec = hidden
        ? BACKGROUND_LOOK_AHEAD_SEC
        : MEDIA_SLAVED_LOOK_AHEAD_SEC;
      // The horizon is audio-clock time; at 0.5x it covers half as much song.
      const lookAhead = (horizonSec * rate) / period;

      // A forward skip must not dump the whole skipped span at once: every past-due hit clamps to
      // `now` and fires on the same sample — a loud blast plus hundreds of tracked sources.
      if (
        scheduledUpToBeat !== null &&
        scheduledUpToBeat < currentBeat - reachBack
      ) {
        scheduledUpToBeat = currentBeat - reachBack;
      }

      const startBeat = scheduledUpToBeat ?? currentBeat - reachBack;
      // Windows are half-open, so a beat exactly on the loop end is left to the next pass.
      const loopEndBeat =
        loop !== null && Number.isFinite(loop.end)
          ? (loop.end - opts.anchorMediaTime) / period
          : Number.POSITIVE_INFINITY;
      const endBeat = Math.min(currentBeat + lookAhead, loopEndBeat);
      if (endBeat <= startBeat) return;

      const callback = storedCallback;
      if (!callback) return;
      // Every hit is timed from the reference reading, the one `timing` checks the clock against.
      const beatZeroAudioTime = timing.audioTimeAt(
        mediaTime - currentBeat * period
      );
      // Beats are `period / rate` apart on the audio clock: pass the tempo the listener hears.
      const tempo = opts.bpm * rate;
      if (update.kind === 'resumed') {
        // The beat the wrap landed on, later than a normal hit may be. Only that one: everything
        // since would fire on the same sample.
        const reach = (MEDIA_CLOCK_LANDING_REACH_SEC * rate) / period;
        const owedBeat = (update.owedFrom - opts.anchorMediaTime) / period;
        const owedEnd = Math.min(startBeat, owedBeat + 2 * reach);
        const oldest =
          currentBeat -
          (mediaClockLandingLateBudgetSec(period / rate) * rate) / period;
        const owedStart = Math.max(owedBeat, oldest);
        if (owedStart < owedEnd)
          callback(owedStart, owedEnd, beatZeroAudioTime, tempo, ctx);
      }
      callback(startBeat, endBeat, beatZeroAudioTime, tempo, ctx);
      scheduledUpToBeat = endBeat;
    });
  };

  const rafTick = (): void => {
    if (!storedCallback || !playing()) {
      raf = 0;
      return;
    }
    runTick();
    // eslint-disable-next-line no-restricted-syntax -- backgroundTimer ticks when hidden
    raf = window.requestAnimationFrame(rafTick);
  };

  const startDriver = (): void => {
    const begin = (): void => {
      if (!storedCallback || !playing() || raf) return;
      // Tick now, as the metronome does, rather than a promise and a frame from now: by then the
      // playhead was 120-160 ms past a section start (measured), and its beat 1 was gone.
      runTick();
      // eslint-disable-next-line no-restricted-syntax -- backgroundTimer ticks when hidden
      raf = window.requestAnimationFrame(rafTick);
    };
    if (assetsDecoded) begin();
    else void warmAssets().then(begin);
    if (!backgroundTimer) {
      // Guarded to hidden so it never double-drives the foreground rAF loop.
      backgroundTimer = window.setInterval(() => {
        if (typeof document === 'undefined' || !document.hidden) return;
        runTick();
      }, BACKGROUND_TICK_INTERVAL_MS);
    }
  };

  const stopDriver = (): void => {
    if (raf) window.cancelAnimationFrame(raf);
    raf = 0;
    if (backgroundTimer) window.clearInterval(backgroundTimer);
    backgroundTimer = 0;
    scheduledUpToBeat = null;
    lastGrid = null;
    timing.reset();
    // Paused or stopped: the hits queued ahead must not sound.
    player.cancelPending();
  };

  return {
    cue: () => {
      if (!storedCallback || playing()) return;
      cued = true;
      startDriver();
    },
    uncue: () => {
      if (!cued) return;
      cued = false;
      if (!opts.isPlaying) stopDriver();
    },
    tickNow: () => {
      // No frame asked for means the driver is stopped, or still loading its samples.
      if (raf) runTick();
    },
    syncPlayback: () => {
      if (storedCallback && playing()) startDriver();
      else stopDriver();
    },
    destroy: () => {
      storedCallback = null;
      stopDriver();
      player.destroy();
    },
    isReady: () => assetsDecoded,
    whenReady: () => warmAssets(),
    loadSound: async () => {
      // Every sample is warmed as one batch; per-sound calls are a no-op beyond that.
      await warmAssets();
    },
    playAt: (soundName, audioTime, volume) => {
      player.playNowIfReady(soundName as never, volume, undefined, audioTime);
    },
    setCallback: (cb) => {
      storedCallback = cb;
      if (cb && playing()) {
        scheduledUpToBeat = null;
        startDriver();
      } else {
        stopDriver();
      }
    },
  };
}
