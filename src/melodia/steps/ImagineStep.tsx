import Button from '@mui/material/Button';
import type { ReactElement } from 'react';
import type { Tune } from '../types';
import type { TuneRun } from '../useTuneRun';
import StepFrame, { RunStatus } from './StepFrame';

export default function ImagineStep({
  tune,
  run,
  done,
  onNext,
}: {
  tune: Tune;
  run: TuneRun;
  done: boolean;
  onNext: () => void;
}): ReactElement {
  const active = run.state.status === 'running' || run.state.status === 'starting';
  return (
    <StepFrame
      title="Imagine it"
      stage={active ? 'running' : done ? 'done' : 'ready'}
      actions={
        active ? (
          <Button variant="outlined" onClick={run.cancel}>
            Stop
          </Button>
        ) : (
          <>
            <Button variant={done ? 'outlined' : 'contained'} onClick={() => void run.start()}>
              {done ? 'Imagine again' : 'Start the click'}
            </Button>
            {done && (
              <Button variant="contained" onClick={onNext}>
                Next
              </Button>
            )}
          </>
        )
      }
    >
      {active || run.state.status === 'blocked' ? (
        <RunStatus state={run.state} beatsPerBar={tune.beatsPerBar} now="Hear it in your head" />
      ) : (
        <p>Stay silent and hear each note in your head as the line reaches it.</p>
      )}
    </StepFrame>
  );
}
