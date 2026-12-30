import Button from '@mui/material/Button';
import { useState, type ReactElement } from 'react';
import type { LessonAudio } from '../lessonAudio';
import type { Placement } from '../types';
import StepFrame from './StepFrame';

export default function KeyStep({
  audio,
  placement,
  onNext,
}: {
  audio: LessonAudio;
  placement: Placement;
  onNext: () => void;
}): ReactElement {
  const [heard, setHeard] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const play = async () => {
    try {
      setBlocked(false);
      if ((await audio.playKey(placement)) !== null) setHeard(true);
    } catch {
      setBlocked(true);
    }
  };
  return (
    <StepFrame
      title="Hear the key"
      stage={heard ? 'heard' : 'ready'}
      actions={
        <>
          <Button variant={heard ? 'outlined' : 'contained'} onClick={() => void play()}>
            {heard ? 'Hear again' : 'Play the key'}
          </Button>
          {heard && (
            <Button variant="contained" onClick={onNext}>
              Next
            </Button>
          )}
        </>
      }
    >
      <p>You&apos;ll hear do, mi, sol, mi, do. Sing it back until do feels like home.</p>
      {blocked && <p role="alert">Your browser blocked the sound. Tap the button again.</p>}
    </StepFrame>
  );
}
