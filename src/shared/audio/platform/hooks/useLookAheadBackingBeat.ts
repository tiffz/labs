import { useEffect, useRef } from 'react';
import type { AudioPlayer } from '../../audioPlayer';
import { DEFAULT_LOOK_AHEAD_SEC, LookAheadAudioScheduler } from '../scheduling/LookAheadAudioScheduler';
import { scheduleDrumPatternWindow } from '../scheduling/scheduleDrumPatternWindow';
import { audioPlayer } from '../../../rhythm/drumAudioPlayer';
import { rhythmPlayer } from '../../../rhythm/rhythmPlayer';
import type { ParsedRhythm } from '../../../rhythm/types';

export type UseLookAheadBackingBeatOptions = {
  enabled: boolean;
  pattern: ParsedRhythm | null;
  gain: number;
};

/** Keeps rounding from putting the next loop's first hit at the end of this one, where it would play twice. */
const LOOP_END_GUARD_SEC = 1e-6;

/**
 * Plays a second drum pattern under the rhythmPlayer loop (look-ahead).
 *
 * It borrows rhythmPlayer's AudioContext and loaded sounds. With its own, it downloaded 2.4 MB as
 * the page opened, and stayed silent: a context made before the first click starts suspended.
 */
export function useLookAheadBackingBeat({
  enabled,
  pattern,
  gain,
}: UseLookAheadBackingBeatOptions): void {
  const liveRef = useRef({ pattern, gain });
  useEffect(() => {
    liveRef.current = { pattern, gain };
  }, [pattern, gain]);

  useEffect(() => {
    if (!enabled) return;

    let voice: AudioPlayer | null = null;
    let session: number | null = null;
    let queuedUpToSec = Number.NEGATIVE_INFINITY;

    const scheduler = new LookAheadAudioScheduler();
    scheduler.start(() => {
      const transport = rhythmPlayer.getLoopTransportSnapshot();
      if (!transport) return;

      if (transport.session !== session) {
        voice?.stopAllSounds();
        voice = audioPlayer.createVoice();
        session = transport.session;
        queuedUpToSec = Number.NEGATIVE_INFINITY;
      }
      const now = voice?.getAudioContext()?.currentTime;
      if (!voice || now === undefined) return;

      const player = voice;
      const live = liveRef.current;
      const fromSec = Math.max(queuedUpToSec, now);
      const horizonSec = now + DEFAULT_LOOK_AHEAD_SEC;

      for (const loop of transport.loops) {
        // Never claim time past the last known loop: the next one can appear a frame after the
        // horizon crosses into it, and its first beat would count as already queued.
        const toSec = Math.min(horizonSec, loop.startSec + loop.durationSec - LOOP_END_GUARD_SEC);
        if (toSec <= fromSec) continue;
        queuedUpToSec = toSec;
        if (!live.pattern) continue;
        const beatsAt = (sec: number) => ((sec - loop.startSec) * loop.bpm) / 60;
        scheduleDrumPatternWindow({
          rhythm: live.pattern,
          timeSignature: transport.timeSignature,
          tempo: loop.bpm,
          volume: live.gain * 100,
          scheduledUpToBeats: beatsAt(fromSec),
          scheduleEndBeats: beatsAt(toSec),
          startAudioTime: loop.startSec,
          playAt: (sound, audioTime, volume) =>
            player.playNowIfReady(sound, volume, undefined, audioTime),
        });
      }
    });

    return () => {
      scheduler.stop();
      voice?.stopAllSounds();
    };
  }, [enabled]);
}
