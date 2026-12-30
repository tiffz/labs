import { useCallback, useEffect, useRef, useState } from 'react';
import type { LessonAudio, Run } from './lessonAudio';
import type { Tune } from './types';

export type RunState =
  | { status: 'idle' }
  | { status: 'starting' }
  /** `beat` is negative while counting in. */
  | { status: 'running'; beat: number }
  | { status: 'blocked' };

export interface TuneRun {
  state: RunState;
  /** Resolves with the run, or `null` if sound is blocked or the run was cancelled. Never rejects. */
  start: () => Promise<Run | null>;
  cancel: () => void;
}

/**
 * Counts in, follows the tune, and calls `onEnd` once when it is over. `tailSec` waits past the last
 * beat, because sound reaches a mic late.
 */
export function useTuneRun(audio: LessonAudio, tune: Tune, onEnd: () => void, tailSec = 0.2): TuneRun {
  const [state, setState] = useState<RunState>({ status: 'idle' });
  const frame = useRef(0);
  const turn = useRef(0);
  const onEndRef = useRef(onEnd);
  useEffect(() => {
    onEndRef.current = onEnd;
  }, [onEnd]);

  const cancel = useCallback(() => {
    turn.current += 1;
    cancelAnimationFrame(frame.current);
    audio.stop();
    setState({ status: 'idle' });
  }, [audio]);

  const start = useCallback(async () => {
    cancel();
    const mine = turn.current;
    setState({ status: 'starting' });
    let run: Run | null = null;
    let blocked = false;
    try {
      run = await audio.startRun(tune);
    } catch {
      blocked = true;
    }
    if (mine !== turn.current) return null;
    if (!run) {
      setState({ status: blocked ? 'blocked' : 'idle' });
      return null;
    }
    const beatSec = 60 / tune.bpm;
    const follow = () => {
      const seconds = run.position();
      if (seconds > tune.totalBeats * beatSec + tailSec) {
        turn.current += 1;
        setState({ status: 'idle' });
        onEndRef.current();
        return;
      }
      setState({ status: 'running', beat: seconds / beatSec });
      frame.current = requestAnimationFrame(follow);
    };
    follow();
    return run;
  }, [audio, cancel, tailSec, tune]);

  // The page stops following the tune when it is hidden, so stop the clicks with it.
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) cancel();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      turn.current += 1;
      cancelAnimationFrame(frame.current);
      audio.stop();
    };
  }, [audio, cancel]);

  return { state, start, cancel };
}
