import Button from '@mui/material/Button';
import { useState, type ReactElement } from 'react';
import { describeTake } from '../describeTake';
import type { LessonAudio, Take } from '../lessonAudio';
import type { TakeScore } from '../scoring/scoreTake';
import type { Placement, Tune } from '../types';
import StepFrame from './StepFrame';

export default function CheckStep({
  audio,
  tune,
  placement,
  score,
  take,
  nextLabel,
  onAgain,
  onNext,
}: {
  audio: LessonAudio;
  tune: Tune;
  placement: Placement;
  score: TakeScore;
  take: Take | null;
  nextLabel: string;
  onAgain: () => void;
  onNext: () => void;
}): ReactElement {
  const [problem, setProblem] = useState(false);
  const { headline, details } = describeTake(score, tune);
  const play = async (sound: () => Promise<number | null>) => {
    try {
      setProblem(false);
      await sound();
    } catch {
      setProblem(true);
    }
  };
  return (
    <StepFrame
      title={headline}
      stage="scored"
      actions={
        <>
          <Button variant="outlined" onClick={onAgain}>
            Sing again
          </Button>
          <Button variant="contained" onClick={onNext}>
            {nextLabel}
          </Button>
        </>
      }
    >
      {details.map((detail) => (
        <p key={detail}>{detail}</p>
      ))}
      <div className="melodia-listen">
        <Button size="small" onClick={() => void play(() => audio.playTune(tune, placement))}>
          Hear the tune
        </Button>
        {take && (
          <Button size="small" onClick={() => void play(() => audio.playTake(take, tune, placement, score.lagSec))}>
            Hear your take
          </Button>
        )}
      </div>
      {problem && <p role="alert">We couldn&apos;t play that. Try again.</p>}
    </StepFrame>
  );
}
