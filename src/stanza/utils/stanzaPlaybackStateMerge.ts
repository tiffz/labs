import { startTransition, type Dispatch, type SetStateAction } from 'react';

export interface StanzaPlaybackSnapshot {
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  playbackRate: number;
}

/** Avoid React re-renders when transport ticks change imperceptibly. */
export function mergeStanzaPlaybackSnapshot(
  prev: StanzaPlaybackSnapshot,
  next: StanzaPlaybackSnapshot,
  opts?: { timeEpsilonSec?: number; playingTimeEpsilonSec?: number }
): StanzaPlaybackSnapshot {
  /** Paused/scrub: keep playhead responsive. Playing: coarser paint to avoid tab OOM. */
  const eps = next.isPlaying
    ? (opts?.playingTimeEpsilonSec ?? 0.2)
    : (opts?.timeEpsilonSec ?? 0.04);
  if (
    Math.abs(prev.currentTime - next.currentTime) < eps &&
    prev.duration === next.duration &&
    prev.isPlaying === next.isPlaying &&
    prev.playbackRate === next.playbackRate
  ) {
    return prev;
  }
  return next;
}

/**
 * Show what the YouTube player reports. Playing, this renders the whole page, so it is a transition:
 * React yields to the frames that queue beats. Rendered at once on a slow page, beat 1 of a start or
 * a loop pass was lost. A pause has no beats to protect and shows at once.
 */
export function showStanzaYoutubePlayback(
  setPlayback: Dispatch<SetStateAction<StanzaPlaybackSnapshot>>,
  next: StanzaPlaybackSnapshot
): void {
  const update = () =>
    setPlayback((prev) => mergeStanzaPlaybackSnapshot(prev, next));
  if (next.isPlaying) startTransition(update);
  else update();
}
