import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { ensureYouTubeIframeApi, readYouTubeIframeApi, type YtPlayerInstance } from './labsYouTubeIframeApi';

export interface LabsYouTubePlaybackState {
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  /**
   * Loading on its way to playing: after Play, after a seek while playing, or on a slow network. The
   * clock holds still until `isPlaying`, whose first reading is already 0.1-0.2 s on (measured).
   */
  isBuffering: boolean;
  playbackRate: number;
}

export interface LabsYouTubeController {
  play: () => void;
  pause: () => void;
  seekTo: (seconds: number) => void;
  /** Current playback time in seconds (for tight loop / transport sync; not every UI tick). */
  getCurrentTime: () => number;
  setPlaybackRate: (rate: number) => void;
  /** Speed the player is actually at; NaN when it cannot say. */
  getPlaybackRate?: () => number;
  /** True while the clock is held by loading, from the moment a seek is sent to a playing video. */
  isLoading: () => boolean;
  /** 0–100 per YouTube IFrame API. */
  setVolume: (volume: number) => void;
  getVolume: () => number;
}

export interface LabsYouTubePlayerProps {
  videoId: string;
  /** Passed to YouTube IFrame `playerVars` (e.g. loop + playlist for repeat-one). */
  playerVars?: Record<string, number | string>;
  onStateChange?: (state: LabsYouTubePlaybackState) => void;
  onControllerReady?: (controller: LabsYouTubeController | null) => void;
  /** YouTube IFrame API `onError` payload: 2 invalid param, 5 HTML5, 100 not found, 101/150 embed not allowed. */
  onPlayerError?: (errorCode: number) => void;
  /** Fires once when the player reaches the natural end of the video (YouTube `ENDED`). */
  onEnded?: () => void;
  hostClassName?: string;
  iframeClassName?: string;
}

type YtInstance = YtPlayerInstance;

/** A reading this close to the chosen start, or past it, means the player got there. */
const START_ARRIVED_SEC = 0.25;
/** After this, believe the player: it did not go where it was told. */
const START_ARRIVES_WITHIN_MS = 2_000;
/** A seek that has not made the player load by now will not. */
const SEEK_LOADS_WITHIN_MS = 100;

const LabsYouTubePlayer: React.FC<LabsYouTubePlayerProps> = ({
  videoId,
  playerVars,
  onStateChange,
  onControllerReady,
  onPlayerError,
  onEnded,
  hostClassName = 'labs-youtube-host',
  iframeClassName = 'labs-youtube-iframe',
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YtInstance | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const onStateChangeRef = useRef(onStateChange);
  const onControllerReadyRef = useRef(onControllerReady);
  const onPlayerErrorRef = useRef(onPlayerError);
  const onEndedRef = useRef(onEnded);
  const prevYtPlayerStateRef = useRef<number | null>(null);
  /**
   * Where to start a video that has not played yet. YouTube starts such a video by itself on
   * `seekTo`, so the position waits here until something plays it. Once sent, it stays until the
   * player reports it: for about 100 ms more the player still says 0.
   */
  const startRef = useRef<{ sec: number; sentAtMs: number | null } | null>(null);
  /** When a playing video was told to seek. It says BUFFERING about 10 ms later (measured). */
  const seekSentAtMsRef = useRef(Number.NEGATIVE_INFINITY);
  const playerDomId = useMemo(() => `labs-yt-${crypto.randomUUID()}`, []);

  useEffect(() => {
    onStateChangeRef.current = onStateChange;
  }, [onStateChange]);

  useEffect(() => {
    onControllerReadyRef.current = onControllerReady;
  }, [onControllerReady]);

  useEffect(() => {
    onPlayerErrorRef.current = onPlayerError;
  }, [onPlayerError]);

  useEffect(() => {
    onEndedRef.current = onEnded;
  }, [onEnded]);

  const sendStart = useCallback((player: YtInstance) => {
    const start = startRef.current;
    if (!start || start.sentAtMs != null) return;
    start.sentAtMs = performance.now();
    player.seekTo(start.sec, true);
  }, []);

  const readTime = useCallback((player: YtInstance): number => {
    const start = startRef.current;
    if (start && start.sentAtMs == null) return start.sec;
    const t = player.getCurrentTime();
    if (!start) return t;
    // The stale reading is exactly 0, which is near a start in the first quarter second too.
    const arrived = (t > 0 || start.sec === 0) && t >= start.sec - START_ARRIVED_SEC;
    if (!arrived && performance.now() - start.sentAtMs! < START_ARRIVES_WITHIN_MS) return start.sec;
    startRef.current = null;
    return t;
  }, []);

  const emitState = useCallback(() => {
    const player = playerRef.current;
    const YT = readYouTubeIframeApi();
    if (!player || !onStateChangeRef.current || !YT) return;
    // The 500ms poll (and YouTube's own onStateChange) can fire while the iframe is mid-teardown or
    // in a broken state after a video/network/ad error — `getPlayerState()` etc. then throw across
    // the iframe boundary. Swallow so it never surfaces as an `Uncaught` in LabsYouTubePlayer.
    try {
      const st = player.getPlayerState();
      const BUFFERING = YT.PlayerState?.BUFFERING ?? 3;
      const PLAYING = YT.PlayerState?.PLAYING ?? 1;
      // Play pressed inside the video: it started without going through `play`.
      if (st === BUFFERING || st === PLAYING) sendStart(player);
      if (st === BUFFERING) seekSentAtMsRef.current = Number.NEGATIVE_INFINITY;
      const ENDED = YT.PlayerState?.ENDED ?? 0;
      const prev = prevYtPlayerStateRef.current;
      if (prev !== null && prev !== ENDED && st === ENDED) {
        onEndedRef.current?.();
      }
      prevYtPlayerStateRef.current = st;
      const playing = st === PLAYING;
      const nextState = {
        currentTime: readTime(player) || 0,
        duration: player.getDuration() || 0,
        isPlaying: playing,
        isBuffering: st === BUFFERING,
        playbackRate: player.getPlaybackRate?.() || 1,
      };
      try {
        onStateChangeRef.current(nextState);
      } catch (err) {
        console.warn('[labs-youtube] onStateChange handler failed', err);
      }
    } catch {
      /* iframe not ready / torn down — skip this tick */
    }
  }, [readTime, sendStart]);

  useEffect(() => {
    if (!videoId || !hostRef.current) return;

    let mounted = true;
    ensureYouTubeIframeApi()
      .then(() => {
        if (!mounted || !readYouTubeIframeApi()?.Player) return;
        if (!hostRef.current) return;
        hostRef.current.innerHTML = '';
        const mountNode = document.createElement('div');
        mountNode.id = playerDomId;
        hostRef.current.appendChild(mountNode);
        const ytApi = readYouTubeIframeApi()!;
        const origin =
          typeof window !== 'undefined' && window.location?.origin ? window.location.origin : undefined;
        const player = new ytApi.Player(playerDomId, {
          videoId,
          playerVars: {
            enablejsapi: 1,
            modestbranding: 1,
            rel: 0,
            ...(origin ? { origin } : {}),
            ...playerVars,
          },
          events: {
            onReady: () => {
              emitState();
              onControllerReadyRef.current?.({
                play: () => {
                  try {
                    player.unMute();
                    sendStart(player);
                    player.playVideo();
                  } catch {
                    /* iframe not ready / torn down */
                  }
                },
                pause: () => {
                  try {
                    player.pauseVideo();
                  } catch {
                    /* iframe not ready / torn down */
                  }
                },
                seekTo: (seconds: number) => {
                  try {
                    const t = Math.max(0, seconds);
                    const st = player.getPlayerState();
                    const UNSTARTED = -1;
                    if (st === UNSTARTED || st === (ytApi.PlayerState?.CUED ?? 5)) {
                      startRef.current = { sec: t, sentAtMs: null };
                      return;
                    }
                    startRef.current = null;
                    if (st === (ytApi.PlayerState?.PLAYING ?? 1)) seekSentAtMsRef.current = performance.now();
                    player.seekTo(t, true);
                  } catch {
                    /* iframe not ready / torn down */
                  }
                },
                /**
                 * NaN when the player cannot say — never 0.
                 *
                 * Returning 0 on failure made a dead controller indistinguishable from a playhead
                 * at the very start of the track, and `Number.isFinite(0)` is true, so every
                 * consumer accepted it. In Stanza that meant section looping compared a bogus 0
                 * against the section end, never crossed it, and played on for bars. Callers must
                 * treat a non-finite reading as "unknown", which they already do via `isFinite`.
                 */
                getCurrentTime: () => {
                  try {
                    const t = readTime(player);
                    return typeof t === 'number' && Number.isFinite(t) ? t : Number.NaN;
                  } catch {
                    return Number.NaN;
                  }
                },
                setPlaybackRate: (rate: number) => {
                  try {
                    player.setPlaybackRate(rate);
                  } catch {
                    /* unsupported rate */
                  }
                },
                getPlaybackRate: () => {
                  try {
                    const r = player.getPlaybackRate?.();
                    return typeof r === 'number' && Number.isFinite(r) && r > 0 ? r : Number.NaN;
                  } catch {
                    return Number.NaN;
                  }
                },
                isLoading: () => {
                  try {
                    return (
                      player.getPlayerState() === (ytApi.PlayerState?.BUFFERING ?? 3) ||
                      performance.now() - seekSentAtMsRef.current < SEEK_LOADS_WITHIN_MS
                    );
                  } catch {
                    return false;
                  }
                },
                setVolume: (volume: number) => {
                  try {
                    const v = Math.max(0, Math.min(100, Math.round(volume)));
                    player.setVolume(v);
                    if (v <= 0) player.mute();
                    else player.unMute();
                  } catch {
                    /* ignore */
                  }
                },
                getVolume: () => {
                  try {
                    return player.getVolume?.() ?? 100;
                  } catch {
                    return 100;
                  }
                },
              });
            },
            onStateChange: () => {
              emitState();
            },
            onError: (event) => {
              onPlayerErrorRef.current?.(event.data);
            },
          },
        });
        playerRef.current = player;
        /** Transport RAF reads live time; UI paint is throttled via mergeStanzaPlaybackSnapshot. */
        pollTimerRef.current = window.setInterval(() => {
          emitState();
        }, 500);
      })
      .catch((error) => {
        console.error('LabsYouTubePlayer: failed to init YouTube player', error);
      });

    return () => {
      mounted = false;
      prevYtPlayerStateRef.current = null;
      startRef.current = null;
      onControllerReadyRef.current?.(null);
      if (pollTimerRef.current !== null) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch {
          /* ignore */
        }
        playerRef.current = null;
      }
    };
  }, [videoId, playerDomId, playerVars, emitState, readTime, sendStart]);

  return (
    <div className={hostClassName}>
      <div ref={hostRef} className={iframeClassName} />
    </div>
  );
};

export default LabsYouTubePlayer;
