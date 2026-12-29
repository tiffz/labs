import Button from '@mui/material/Button';
import { useCallback, useEffect, useRef, type ReactElement } from 'react';
import type { Run } from '../lessonAudio';
import type { TapScore } from '../scoring/scoreTaps';
import type { Tune } from '../types';
import type { TuneRun } from '../useTuneRun';
import StepFrame, { RunStatus } from './StepFrame';

export interface TapStepProps {
  tune: Tune;
  run: TuneRun;
  /** Where the running tune's taps are collected, so the caller can score them when it ends. */
  taps: { current: number[] };
  score: TapScore | null;
  onStart: () => void;
  onNext: () => void;
}

export default function TapStep({ tune, run, taps, score, onStart, onNext }: TapStepProps): ReactElement {
  const { cancel } = run;
  const live = useRef<Run | null>(null);
  const active = run.state.status === 'running' || run.state.status === 'starting';

  const tap = useCallback(() => {
    const at = live.current?.position();
    // A tap in the count-in is practice. One just before the first beat is an early first note.
    if (at !== undefined && at > -0.3) taps.current.push(at);
  }, [taps]);

  const begin = async () => {
    taps.current = [];
    onStart();
    live.current = await run.start();
  };

  useEffect(() => {
    if (!active) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.code === 'Escape') {
        cancel();
        return;
      }
      if (event.code !== 'Space' && event.code !== 'Enter') return;
      // A key pressed on another control is meant for that control.
      const control = (event.target as Element | null)?.closest?.('button, input, select, a');
      if (control && !control.classList.contains('melodia-tap-pad')) return;
      event.preventDefault();
      if (!event.repeat) tap();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, cancel, tap]);

  if (active) {
    return (
      <StepFrame
        title="Tap the rhythm"
        stage="running"
        actions={
          <>
            <button type="button" className="melodia-tap-pad" onPointerDown={tap}>
              Tap
            </button>
            <Button variant="outlined" className="melodia-stop" onClick={cancel}>
              Stop
            </Button>
          </>
        }
      >
        <RunStatus state={run.state} beatsPerBar={tune.beatsPerBar} now="Tap each note" />
      </StepFrame>
    );
  }
  return (
    <StepFrame
      title="Tap the rhythm"
      stage={score ? 'scored' : 'ready'}
      actions={
        <>
          <Button variant={score ? 'outlined' : 'contained'} onClick={() => void begin()}>
            {score ? 'Tap again' : 'Start tapping'}
          </Button>
          {score && (
            <Button variant="contained" onClick={onNext}>
              Next
            </Button>
          )}
        </>
      }
    >
      {run.state.status === 'blocked' ? (
        <RunStatus state={run.state} beatsPerBar={tune.beatsPerBar} now="" />
      ) : score ? (
        <p role="status">
          <strong>
            {score.right} of {score.total} notes on time
          </strong>
          {score.extra > 0 && `, and ${score.extra} extra ${score.extra === 1 ? 'tap' : 'taps'}`}
        </p>
      ) : (
        <p>Forget the pitches for now. After {tune.beatsPerBar} clicks, tap once for each note.</p>
      )}
    </StepFrame>
  );
}
