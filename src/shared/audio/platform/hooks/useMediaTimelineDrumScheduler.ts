import type { DrumScheduler } from '../../../components/music/DrumAccompaniment';
import type { TimeSignature } from '../../../rhythm/types';
import {
  labsPlaybackSafeCall,
  labsPlaybackSafeCallAsync,
} from '../../../utils/labsPlaybackSafeCall';
import { createDrumAudioPlayer } from '../players/createDrumAudioPlayer';
import {
  MEDIA_SLAVED_LOOK_AHEAD_SEC,
  MediaHitQueue,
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
  /** True while a media element seeks: its clock reads the target, and nothing plays yet. */
  isMediaSeeking?: () => boolean;
  /** Where the song stops, in media seconds; NaN or 0 while the player cannot say. */
  getSongEnd?: () => number | undefined;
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
  /** The cue is over: the host rendered `isPlaying`. */
  uncue(): void;
  /**
   * Playback stopped: call off what is queued, without waiting for the host to render it, which can
   * take 470 ms. Silent until the next `cue`, or until the render.
   */
  halt(): void;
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
  /** Stopped ahead of `opts.isPlaying`; see `halt`. */
  let halted = false;
  const playing = (): boolean => !halted && (opts.isPlaying || cued);
  /** What to queue next, by the same rules as the click. */
  const queue = new MediaHitQueue();
  /** Resolves once every sample is decoded, so the tick never awaits a load. */
  let assetsReady: Promise<void> | null = null;
  let assetsDecoded = false;

  /**
   * Warm every sample once, up front.
   *
   * The tick used to `await player.ensureReady()` inline, which triggered a fetch + decode of every
   * sample on the first frame. Until those resolved, `playNowIfReady` dropped each hit silently and
   * the queue advanced anyway — so the opening beats were lost with no retry. That is the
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
    const callback = storedCallback;
    const { bpm, anchorMediaTime } = opts;
    if (!callback || !playing() || !(bpm > 0) || !Number.isFinite(bpm)) return;
    const ctx = player.getAudioContext();
    // Assets are warmed before the loop starts; if they are somehow not ready yet, skip this tick
    // WITHOUT advancing the queue, so the beats are scheduled on a later tick instead of
    // being silently dropped.
    if (!ctx || !player.isReady()) return;

    labsPlaybackSafeCall('drum scheduler callback', () => {
      const mediaTime = opts.getMediaTime();
      const rate = readPlaybackRate(opts);
      const beatSec = 60 / bpm;
      const hidden = typeof document !== 'undefined' && document.hidden;
      const { stale, owed, due } = queue.next(
        { mediaTime, audioTime: ctx.currentTime, rate },
        { anchorSec: anchorMediaTime, beatSec },
        {
          lookAheadSec: hidden
            ? BACKGROUND_LOOK_AHEAD_SEC
            : MEDIA_SLAVED_LOOK_AHEAD_SEC,
          trustFrozen: hidden,
          songEndSec: opts.getSongEnd?.(),
          landed: opts.isMediaSeeking?.(),
          starting: cued,
          loading: opts.isMediaLoading?.(),
          loop: opts.getLoopEnd?.(mediaTime) ?? null,
        }
      );
      // Hits that have not started; ones already sounding ring out.
      if (stale) player.cancelPending();
      const beatAt = (song: number) => (song - anchorMediaTime) / beatSec;
      for (const window of [owed, due]) {
        if (!window) continue;
        callback(
          beatAt(window.from),
          beatAt(window.to),
          queue.audioTimeAt(anchorMediaTime),
          // Beats are `beatSec / rate` apart on the audio clock: pass the tempo the listener hears.
          bpm * rate,
          ctx
        );
      }
    });
  };

  const rafTick = (): void => {
    if (!storedCallback || !playing()) {
      raf = 0;
      return;
    }
    runTick();
    raf = window.requestAnimationFrame(rafTick);
  };

  /**
   * Guarded to hidden so it never double-drives the foreground rAF loop. Runs as the tab hides too:
   * the timer can be a second away, and only half a second is queued.
   */
  const tickIfHidden = (): void => {
    if (typeof document !== 'undefined' && document.hidden) runTick();
  };

  const startDriver = (): void => {
    const begin = (): void => {
      if (!storedCallback || !playing()) return;
      if (raf) return tickIfHidden(); // A frame will come, but not in a hidden tab.
      // Tick now, as the metronome does, rather than a promise and a frame from now: by then the
      // playhead was 120-160 ms past a section start (measured), and its beat 1 was gone.
      runTick();
      raf = window.requestAnimationFrame(rafTick);
    };
    if (assetsDecoded) begin();
    else void warmAssets().then(begin);
    if (!backgroundTimer) {
      backgroundTimer = window.setInterval(
        tickIfHidden,
        BACKGROUND_TICK_INTERVAL_MS
      );
      document.addEventListener('visibilitychange', tickIfHidden);
    }
  };

  const stopDriver = (): void => {
    if (raf) window.cancelAnimationFrame(raf);
    raf = 0;
    if (backgroundTimer) {
      window.clearInterval(backgroundTimer);
      document.removeEventListener('visibilitychange', tickIfHidden);
    }
    backgroundTimer = 0;
    queue.reset();
    // Paused or stopped: the hits queued ahead must not sound.
    player.cancelPending();
  };

  return {
    cue: () => {
      if (!storedCallback || playing()) return;
      halted = false;
      cued = true;
      startDriver();
    },
    uncue: () => {
      if (!cued) return;
      cued = false;
      if (!opts.isPlaying) stopDriver();
    },
    halt: () => {
      if (!playing()) return;
      halted = true;
      cued = false;
      stopDriver();
    },
    tickNow: () => {
      // No frame asked for means the driver is stopped, or still loading its samples.
      if (raf) runTick();
    },
    syncPlayback: () => {
      if (!opts.isPlaying) halted = false;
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
        queue.reset();
        startDriver();
      } else {
        stopDriver();
      }
    },
  };
}
