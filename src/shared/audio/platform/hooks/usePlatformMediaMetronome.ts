import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useLayoutEffect,
} from 'react';
import { ensureAudioContextRunning } from '../../../playback/audioContextLifecycle';
import { labsPlaybackSafeCallAsync } from '../../../utils/labsPlaybackSafeCall';
import { MediaTimelineClock } from '../clocks';
import type { MetronomePreferences } from '../metronome/preferences';
import type { TimeSignature } from '../../../rhythm/types';
import {
  GridMetronomeScheduler,
  type GridClickStyle,
  type GridMetronomePlaybackPrefs,
} from '../../metronome/gridMetronomePlayback';
import {
  MEDIA_SLAVED_LOOK_AHEAD_SEC,
  type MediaLoopBounds,
} from '../clocks/mediaClockStep';

/** Foreground horizon, shared with the drum layer so both queue the same window. */
const METRONOME_LOOK_AHEAD_SEC = MEDIA_SLAVED_LOOK_AHEAD_SEC;
/**
 * Hidden-tab horizon. Browsers clamp background timers to ~1Hz; this must cover that gap with
 * room to spare. Matches BACKGROUND_LOOK_AHEAD_SEC in useMediaTimelineDrumScheduler so the click
 * and the drums schedule the same window.
 */
const METRONOME_BACKGROUND_LOOK_AHEAD_SEC = 4.0;

const SAMPLE_CLICK: GridClickStyle = { bright: false, accentBeatOne: true };

let sharedClickCtx: AudioContext | null = null;

/**
 * Resume the one shared click context, creating it only if it does not exist yet.
 *
 * This used to call `new AudioContext()` **unconditionally** and overwrite `sharedClickCtx`,
 * orphaning the previous context without closing it. Since it is called from the first line of
 * Stanza's `playUnified` — which also re-runs on every loop wrap and on premature-end resume —
 * practising a looped section minted one AudioContext per pass. Chrome caps contexts per document
 * (~6) and then throws, after which the metronome and drums are silent for the rest of the session
 * while the `<audio>` element keeps playing normally. That is the "drums are often muted at the
 * start" and "drums don't play at all" report: it depends on how many times you had pressed play.
 *
 * Each orphan also leaked its `visibilitychange` / `statechange` listeners.
 */
export function primePlatformMetronomeAudio(): void {
  const ctx = sharedPlatformMetronomeContext();
  if (ctx) void ensureAudioContextRunning(ctx);
}

/**
 * The one shared click context, created if it does not exist yet. Outside a user gesture it starts
 * suspended, which is enough to decode samples into; `primePlatformMetronomeAudio` resumes it on Play.
 */
function sharedPlatformMetronomeContext(): AudioContext | null {
  if (!sharedClickCtx || sharedClickCtx.state === 'closed') {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctor) return null;
    sharedClickCtx = new Ctor();
  }
  return sharedClickCtx;
}

/** Test seam — drops the shared context so a suite can assert the no-leak invariant. */
export function __resetPlatformMetronomeAudioForTests(): void {
  sharedClickCtx = null;
}

export type UsePlatformMediaMetronomeOptions = {
  enabled: boolean;
  bpm: number | undefined;
  timeSignature: TimeSignature;
  anchorMediaTime: number | undefined;
  getMediaTime: () => number;
  /**
   * Speed the media plays at (`HTMLMediaElement.playbackRate`). Omitted means 1. Without it, every
   * click at 0.5x sounds early by the whole horizon.
   */
  getPlaybackRate?: () => number;
  /** True while the player loads and holds its clock still. Omitted means never. */
  isMediaLoading?: () => boolean;
  /** True while a media element seeks: its clock reads the target, and nothing plays yet. */
  isMediaSeeking?: () => boolean;
  /** Where the song stops, in media seconds; NaN or 0 while the player cannot say. */
  getSongEnd?: () => number | undefined;
  /**
   * The loop playback is in, or null when it does not loop. A click at or past its end would sound beside the next pass's beat 1. Omitted means no loop.
   */
  getLoopEnd?: (mediaTime: number) => MediaLoopBounds | null;
  isPlaying: boolean;
  audioEnabled: boolean;
  preferences: MetronomePreferences;
  muted: boolean;
  /**
   * The user has the metronome on, whether or not its tempo is known yet. Loads the samples now:
   * `enabled` waits for the tempo, and the samples do not need it. Omitted means wait for `enabled`.
   */
  preload?: boolean;
  /** Omitted means the shared `click.mp3`. */
  clickStyle?: GridClickStyle;
};

/** Whether the click is ready to sound from the first beat, for a host to wait on before Play. */
export type PlatformMediaMetronomeReadiness = {
  /** True when the metronome is off, or every sample it needs is decoded. */
  isReady: () => boolean;
  /** Decode what the metronome needs (once) and resolve when done; at once when it is off. */
  whenReady: () => Promise<void>;
  /**
   * Playback is starting: poll from now, without waiting for the host to render `isPlaying`. That
   * render can outlast the start of beat 1. Call from the media `play` event.
   */
  cue: () => void;
  /**
   * Playback stopped: call off what is queued, without waiting for the host to render it, which can
   * take 470 ms. Silent until the next `cue`, or until the render.
   */
  halt: () => void;
  /** The player just reported a change: read its clock now, not on the next frame. */
  tickNow: () => void;
};

/**
 * Media-slaved metronome with look-ahead click/voice scheduling on the subdivision grid.
 */
export function usePlatformMediaMetronome(
  opts: UsePlatformMediaMetronomeOptions
): PlatformMediaMetronomeReadiness {
  const {
    enabled,
    bpm,
    timeSignature,
    anchorMediaTime,
    getMediaTime,
    getPlaybackRate,
    isMediaLoading,
    isMediaSeeking,
    getSongEnd,
    getLoopEnd,
    isPlaying,
    audioEnabled,
    preferences,
    muted,
    preload = false,
    clickStyle = SAMPLE_CLICK,
  } = opts;
  // Read at tick time, so a new loop span needs no restart of the poll loop.
  const getLoopEndRef = useRef(getLoopEnd);
  useEffect(() => {
    getLoopEndRef.current = getLoopEnd;
  }, [getLoopEnd]);

  const clockRef = useRef<MediaTimelineClock | null>(null);
  const schedulerRef = useRef(new GridMetronomeScheduler());
  const prefsRef = useRef(preferences);
  const mutedRef = useRef(muted);
  prefsRef.current = preferences;
  mutedRef.current = muted;
  // Before the effects below, which load what this style needs.
  useLayoutEffect(() => {
    schedulerRef.current.setClickStyle(clickStyle);
  }, [clickStyle]);

  useEffect(() => {
    if (
      !bpm ||
      bpm <= 0 ||
      anchorMediaTime === undefined ||
      !Number.isFinite(anchorMediaTime)
    ) {
      clockRef.current = null;
      return;
    }
    clockRef.current = new MediaTimelineClock({
      bpm,
      timeSignature,
      anchorMediaTime,
      getMediaTime,
    });
    clockRef.current.resyncBeatTracking();
    schedulerRef.current.configure(
      bpm,
      timeSignature,
      prefsRef.current,
      anchorMediaTime
    );
  }, [anchorMediaTime, bpm, timeSignature, getMediaTime]);

  useEffect(() => {
    if (!bpm || bpm <= 0 || anchorMediaTime === undefined) return;
    schedulerRef.current.configure(
      bpm,
      timeSignature,
      preferences,
      anchorMediaTime
    );
  }, [anchorMediaTime, bpm, timeSignature, preferences]);

  /** Polling ahead of `isPlaying`; see `cue`. */
  const cuedRef = useRef(false);
  const isPlayingRef = useRef(isPlaying);
  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  // Not the anchor itself: the scheduler moves its queue to a new grid, and a reset would forget
  // which clicks have sounded, so dragging Beat 1 repeated them.
  const hasGrid =
    bpm !== undefined &&
    bpm > 0 &&
    anchorMediaTime !== undefined &&
    Number.isFinite(anchorMediaTime);
  useEffect(() => {
    // The cue already queued this playback's first clicks: a reset would call them off.
    if (cuedRef.current) return;
    clockRef.current?.resyncBeatTracking();
    schedulerRef.current.reset();
  }, [enabled, isPlaying, hasGrid, muted]);

  /*
   * Load the click before playback starts, as the drum layer does. Loading it in the first poll
   * after Play raced beat 1: on a CI runner the opening click landed 99 ms late, and a slower load
   * drops it.
   */
  /** Whether the metronome will sound; kept in step by the effect below, never during render. */
  const activeRef = useRef(false);
  const loadSamples = useCallback(async () => {
    const ctx = sharedPlatformMetronomeContext();
    if (!ctx) return;
    await labsPlaybackSafeCallAsync('metronome warm samples', () =>
      schedulerRef.current.warm(
        ctx,
        prefsRef.current as GridMetronomePlaybackPrefs
      )
    );
  }, []);
  const samples = useMemo(
    () => ({
      isReady: () =>
        !activeRef.current ||
        schedulerRef.current.isWarm(
          prefsRef.current as GridMetronomePlaybackPrefs
        ),
      whenReady: async () => {
        if (activeRef.current) await loadSamples();
      },
    }),
    [loadSamples]
  );

  useEffect(() => {
    activeRef.current = enabled && audioEnabled && !muted;
    if ((enabled || preload) && audioEnabled && !muted) void loadSamples();
  }, [enabled, preload, audioEnabled, muted, loadSamples]);

  /** The running poll loop, or null when none runs. */
  const pollingRef = useRef<{
    stop: () => void;
    pollNow: () => void;
    pollIfHidden: () => void;
  } | null>(null);
  const stopPolling = useCallback(() => {
    pollingRef.current?.stop();
    pollingRef.current = null;
  }, []);

  const startPolling = useCallback(() => {
    // A frame will come, but not in a hidden tab.
    if (pollingRef.current) return pollingRef.current.pollIfHidden();
    let raf = 0;
    // `poll()` really awaits (context resume polls for up to 400ms; first-use sample fetches). If
    // cleanup runs while it is suspended, the `finally` below would schedule a frame into a dead
    // closure that nothing can cancel — one orphaned 60Hz loop per section boundary, stacking.
    let disposed = false;
    const poll = async (): Promise<void> => {
      if (!audioEnabled || mutedRef.current) return;
      // Never mint a context from inside the tick — that is how the leak compounded.
      // `primePlatformMetronomeAudio` owns creation, on a user gesture.
      const ctx = sharedClickCtx;
      if (!ctx || ctx.state === 'closed') return;
      const mediaTime = getMediaTime();
      const prefs = prefsRef.current as GridMetronomePlaybackPrefs;
      const legacyMetVolume = prefs.masterMuted ? 0 : prefs.masterVolume;
      /*
       * Schedule ahead far enough to survive the gap between polls. A hidden tab clamps the timer
       * below to roughly 1Hz, so without a horizon that covers a whole second the click drops to
       * about one tick a second and returns on an arbitrary beat — while the drum layer, which
       * already schedules BACKGROUND_LOOK_AHEAD_SEC ahead, keeps perfect time. Matching horizons is
       * what keeps the two aux layers on the same beat.
       */
      const hidden = typeof document !== 'undefined' && document.hidden;
      const lookAheadSec = hidden
        ? METRONOME_BACKGROUND_LOOK_AHEAD_SEC
        : METRONOME_LOOK_AHEAD_SEC;
      await schedulerRef.current.pollTimeline(
        ctx,
        mediaTime,
        prefs,
        legacyMetVolume,
        0,
        lookAheadSec,
        {
          rate: getPlaybackRate?.(),
          loop: getLoopEndRef.current?.(mediaTime) ?? null,
          trustFrozen: hidden,
          starting: cuedRef.current,
          loading: isMediaLoading?.(),
          landed: isMediaSeeking?.(),
          songEndSec: getSongEnd?.(),
        }
      );
    };

    const tick = () => {
      void labsPlaybackSafeCallAsync('metronome RAF tick', async () => {
        try {
          await poll();
        } finally {
          if (!disposed) raf = window.requestAnimationFrame(tick);
        }
      });
    };

    // Poll now rather than on the next frame: the playhead sits on beat 1 when playback starts, and
    // a slow first frame lets it pass the late gate before beat 1 is scheduled.
    tick();

    // rAF pauses entirely in a hidden tab while the media element keeps playing, so without this
    // the click drops out the moment you switch tabs and the drum layer and metronome come back
    // out of step. Guarded to hidden so it never double-drives the foreground rAF loop.
    // It runs as the tab hides too: the timer can be a second away, and only half a second is queued.
    const pollIfHidden = () => {
      if (typeof document === 'undefined' || !document.hidden) return;
      void labsPlaybackSafeCallAsync('metronome background tick', poll);
    };
    const backgroundTimer = window.setInterval(pollIfHidden, 500);
    document.addEventListener('visibilitychange', pollIfHidden);

    pollingRef.current = {
      stop: () => {
        disposed = true;
        window.cancelAnimationFrame(raf);
        window.clearInterval(backgroundTimer);
        document.removeEventListener('visibilitychange', pollIfHidden);
      },
      pollNow: () =>
        void labsPlaybackSafeCallAsync('metronome player tick', poll),
      pollIfHidden,
    };
  }, [
    audioEnabled,
    isMediaLoading,
    isMediaSeeking,
    getSongEnd,
    getMediaTime,
    getPlaybackRate,
  ]);

  /** Stopped ahead of `isPlaying`; see `halt`. */
  const haltedRef = useRef(false);
  const stopQueue = useCallback(() => {
    cuedRef.current = false;
    stopPolling();
    schedulerRef.current.reset();
  }, [stopPolling]);
  const halt = useCallback(() => {
    haltedRef.current = isPlayingRef.current;
    stopQueue();
  }, [stopQueue]);

  useEffect(() => {
    // Not playing yet: leave a cue running.
    if (!isPlaying) {
      haltedRef.current = false;
      return;
    }
    if (haltedRef.current) return;
    if (
      !enabled ||
      !bpm ||
      bpm <= 0 ||
      anchorMediaTime === undefined ||
      !Number.isFinite(anchorMediaTime) ||
      muted
    ) {
      if (cuedRef.current) stopQueue();
      return;
    }
    // Takes over the cued loop when there is one.
    startPolling();
    cuedRef.current = false;
    return stopPolling;
  }, [
    enabled,
    bpm,
    anchorMediaTime,
    isPlaying,
    muted,
    startPolling,
    stopPolling,
    stopQueue,
  ]);

  useEffect(() => stopPolling, [stopPolling]);

  const cue = useCallback(() => {
    if ((isPlayingRef.current && !haltedRef.current) || cuedRef.current) return;
    haltedRef.current = false;
    // `clockRef` is null without a tempo and a Beat 1.
    if (!activeRef.current || !clockRef.current) return;
    cuedRef.current = true;
    startPolling();
  }, [startPolling]);

  const tickNow = useCallback(() => pollingRef.current?.pollNow(), []);

  return useMemo(
    () => ({ ...samples, cue, halt, tickNow }),
    [samples, cue, halt, tickNow]
  );
}
