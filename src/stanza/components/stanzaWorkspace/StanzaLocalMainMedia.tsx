import {
  startTransition,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import {
  readBestKnownMediaDurationSec,
  resolveStickyTransportDurationSec,
} from '../../utils/stanzaMediaDuration';
import { mergeStanzaPlaybackSnapshot } from '../../utils/stanzaPlaybackStateMerge';

export type StanzaPlaybackViewState = {
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  playbackRate: number;
};

type StanzaLocalMainMediaProps = {
  songId: string;
  remountKey: number;
  localUrl: string;
  isLocalVideo: boolean;
  videoRef: MutableRefObject<HTMLVideoElement | null>;
  audioRef: MutableRefObject<HTMLAudioElement | null>;
  knownHorizonSecRef: MutableRefObject<number>;
  setPlayback: Dispatch<SetStateAction<StanzaPlaybackViewState>>;
  onRequestPlay: () => void;
  onRequestPause: () => void;
  /** Fires on media `play`: cue the click and drums, snap stems, schedule alignment, sync transpose mirror. */
  onMainPlay: () => void;
  /** Fires on media `playing` / active `timeupdate`: tick click and drums now instead of waiting for the next frame. */
  onMainPlaying?: () => void;
  /** Fires on media `pause`: drop the cue, stop transpose mirrors, pause stems. */
  onMainPause: () => void;
  /** Fires on media `ended`: stop transpose mirrors, then loop or report the stop. */
  onMainEnded: () => void;
};

/**
 * Local main media element (video or audio) with the sticky-duration transport wiring.
 * HTML5 `durationchange` can report a duration shorter than the decoded/fingerprint horizon;
 * every duration write goes through `resolveStickyTransportDurationSec` (root cause class
 * `html5-duration-shrink` — docs/STANZA_PLAYBACK.md § Duration trust).
 */
export default function StanzaLocalMainMedia({
  songId,
  remountKey,
  localUrl,
  isLocalVideo,
  videoRef,
  audioRef,
  knownHorizonSecRef,
  setPlayback,
  onRequestPlay,
  onRequestPause,
  onMainPlay,
  onMainPlaying,
  onMainPause,
  onMainEnded,
}: StanzaLocalMainMediaProps) {
  const handleTimeUpdate = (el: HTMLMediaElement) => {
    // Read now: a transition can run the updater after the song has stopped or wrapped.
    const { currentTime, playbackRate, paused, ended } = el;
    if (!paused && !ended) onMainPlaying?.();
    const elementDurationSec = readBestKnownMediaDurationSec(el);
    const knownHorizonSec = knownHorizonSecRef.current;
    const update = () => {
      setPlayback((p) =>
        mergeStanzaPlaybackSnapshot(p, {
          currentTime,
          duration: resolveStickyTransportDurationSec({
            previousDurationSec: p.duration,
            elementDurationSec,
            knownHorizonSec,
          }),
          // At its end the element is already paused here, with `pause` and `ended` still to come.
          // `ended` decides: a looping song never stops.
          isPlaying: ended ? p.isPlaying : !paused,
          playbackRate,
        })
      );
    };
    // Playing, this renders the whole page about 4 times a second. A transition lets React yield to
    // the frames that queue beats. A paused seek has no beats to protect and shows at once.
    if (paused && !ended) update();
    else startTransition(update);
  };

  const handleLoadedMetadata = (el: HTMLMediaElement) => {
    const fd = readBestKnownMediaDurationSec(el);
    setPlayback((p) => ({
      ...p,
      duration: resolveStickyTransportDurationSec({
        previousDurationSec: p.duration,
        elementDurationSec: fd,
        knownHorizonSec: knownHorizonSecRef.current,
      }),
      playbackRate: el.playbackRate,
    }));
  };

  const handleDurationChange = (el: HTMLMediaElement) => {
    const fd = readBestKnownMediaDurationSec(el);
    if (fd == null) return;
    setPlayback((p) => {
      const next = resolveStickyTransportDurationSec({
        previousDurationSec: p.duration,
        elementDurationSec: fd,
        knownHorizonSec: knownHorizonSecRef.current,
      });
      return p.duration === next ? p : { ...p, duration: next };
    });
  };

  const handlePlay = () => {
    onMainPlay();
    // A transition, so React yields to the frames that queue beat 1. Rendered at once, the workspace
    // blocked the page from before the music started until 50 ms (dev, 1x CPU) or 370 ms (4x) after.
    startTransition(() => {
      setPlayback((p) => (p.isPlaying ? p : { ...p, isPlaying: true }));
    });
  };

  const handlePlaying = () => {
    onMainPlaying?.();
  };

  const handlePause = () => {
    // At the media end `ended` follows in the same task and decides: a looping song never stops.
    // Reporting a stop here re-rendered the workspace twice just as the next pass began, and on a
    // slow page no beat could be queued until both were done.
    const el = isLocalVideo ? videoRef.current : audioRef.current;
    // `!paused`: the frame loop restarted the song before this event arrived.
    if (el && !el.paused) return;
    onMainPause();
    if (el?.ended) return;
    setPlayback((p) => (p.isPlaying ? { ...p, isPlaying: false } : p));
  };

  if (isLocalVideo) {
    return (
      /* eslint-disable-next-line jsx-a11y/media-has-caption -- user recording; no captions */
      <video
        key={`${songId}:${remountKey}`}
        ref={videoRef}
        className="stanza-local-video"
        src={localUrl}
        playsInline
        aria-label="Local video track. Click to play or pause."
        onClick={() => {
          const v = videoRef.current;
          if (!v) return;
          if (v.paused) onRequestPlay();
          else onRequestPause();
        }}
        onTimeUpdate={() => {
          const el = videoRef.current;
          if (el) handleTimeUpdate(el);
        }}
        onLoadedMetadata={() => {
          const el = videoRef.current;
          if (el) handleLoadedMetadata(el);
        }}
        onDurationChange={() => {
          const el = videoRef.current;
          if (el) handleDurationChange(el);
        }}
        onPlay={handlePlay}
        onPlaying={handlePlaying}
        onPause={handlePause}
        onEnded={onMainEnded}
      />
    );
  }

  return (
    /* eslint-disable-next-line jsx-a11y/media-has-caption -- user-supplied audio; no captions */
    <audio
      key={`${songId}:${remountKey}`}
      ref={audioRef}
      className="stanza-local-audio"
      src={localUrl}
      style={{ width: '100%', marginTop: 8, borderRadius: 8 }}
      aria-label="Local audio track"
      onTimeUpdate={() => {
        const el = audioRef.current;
        if (el) handleTimeUpdate(el);
      }}
      onLoadedMetadata={() => {
        const el = audioRef.current;
        if (el) handleLoadedMetadata(el);
      }}
      onDurationChange={() => {
        const el = audioRef.current;
        if (el) handleDurationChange(el);
      }}
      onPlay={handlePlay}
      onPlaying={handlePlaying}
      onPause={handlePause}
      onEnded={onMainEnded}
    />
  );
}
