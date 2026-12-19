import { type ComponentProps } from 'react';

import DrumAccompaniment from '../../../shared/components/music/DrumAccompaniment';
import { useStanzaLiveBeatTime } from '../../hooks/useStanzaLiveBeatTime';

type StanzaLiveDrumsProps = Omit<
  ComponentProps<typeof DrumAccompaniment>,
  'currentBeatTime' | 'currentBeat'
> & {
  /** Transport state. `isPlaying` also needs the drums switched on. */
  transportPlaying: boolean;
  /** Live transport clock: the one the drum scheduler reads. */
  getTime: () => number;
  anchorMediaTime: number;
  /** False without a calibrated BPM and Beat 1: the metronome dots then stay on beat 1. */
  hasGrid: boolean;
  /** Playhead while paused. */
  pausedTime: number;
};

/**
 * The drum panel with its live highlight. The highlight moves about 8 times a second, and its state
 * lives here so that only this panel renders. Held in `StanzaWorkspace`, it rendered the whole page
 * each time, and on a slow page beat 1 waited behind one of those renders.
 */
export default function StanzaLiveDrums({
  transportPlaying,
  getTime,
  anchorMediaTime,
  hasGrid,
  pausedTime,
  ...drums
}: StanzaLiveDrumsProps) {
  const currentBeatTime = useStanzaLiveBeatTime({
    isPlaying: transportPlaying,
    getTime,
    anchorMediaTime,
    bpm: drums.bpm,
    fallbackTime: pausedTime,
  });
  const beatsPerBar = drums.timeSignature.numerator;
  const beat = hasGrid ? Math.floor(currentBeatTime / (60 / drums.bpm)) : 0;
  return (
    <DrumAccompaniment
      {...drums}
      currentBeatTime={currentBeatTime}
      currentBeat={((beat % beatsPerBar) + beatsPerBar) % beatsPerBar}
    />
  );
}
