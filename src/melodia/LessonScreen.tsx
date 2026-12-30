import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import TuneStaff, { type NoteMark } from './components/TuneStaff';
import type { LessonAudio } from './lessonAudio';
import { placeTune } from './placement';
import { scoreTake, type TakeScore } from './scoring/scoreTake';
import { scoreTaps, type TapScore } from './scoring/scoreTaps';
import CheckStep from './steps/CheckStep';
import ImagineStep from './steps/ImagineStep';
import KeyStep from './steps/KeyStep';
import SingStep, { type SungTake } from './steps/SingStep';
import TapStep from './steps/TapStep';
import { traceFor } from './traceFor';
import type { Tune, VoiceRange } from './types';
import { useTuneRun } from './useTuneRun';

const STEPS = ['Key', 'Tap', 'Imagine', 'Sing', 'Check'] as const;
type Step = (typeof STEPS)[number];

/** After this many tunes the syllables hide until Check. Reading the words is not reading the notes. */
const TUNES_WITH_SYLLABLES = 2;

export interface LessonScreenProps {
  audio: LessonAudio;
  tune: Tune;
  range: VoiceRange;
  /** Its place in the lesson, from 1. */
  number: number;
  nextLabel: string;
  onScored: (score: TakeScore) => void;
  onNextTune: () => void;
}

/** One tune, from hearing its key to checking the take. Give it `key={tune.id}` so each starts fresh. */
export default function LessonScreen({
  audio,
  tune,
  range,
  number,
  nextLabel,
  onScored,
  onNextTune,
}: LessonScreenProps): ReactElement {
  const placement = useMemo(() => placeTune(tune, range, number - 1), [number, range, tune]);
  const [showSyllables, setShowSyllables] = useState(number <= TUNES_WITH_SYLLABLES);
  const [step, setStep] = useState<Step>('Key');
  const [tapScore, setTapScore] = useState<TapScore | null>(null);
  const [imagined, setImagined] = useState(false);
  const [sung, setSung] = useState<(SungTake & { score: TakeScore }) | null>(null);
  const [singBeat, setSingBeat] = useState<number | null>(null);
  const taps = useRef<number[]>([]);

  const onRunEnd = useCallback(() => {
    if (step === 'Tap') setTapScore(scoreTaps(taps.current, tune));
    if (step === 'Imagine') setImagined(true);
  }, [step, tune]);
  const run = useTuneRun(audio, tune, onRunEnd);
  const onTap = useCallback((at: number) => {
    taps.current.push(at);
  }, []);

  const go = (next: Step) => {
    // Pressing the step you are on must not cut the sound from under it.
    if (next === step) return;
    run.cancel();
    setSingBeat(null);
    setStep(next);
  };

  const onSung = (take: SungTake) => {
    const score = scoreTake(take.samples, tune, placement);
    setSung({ ...take, score });
    onScored(score);
    go('Check');
  };

  const marks = useMemo(() => {
    const found = new Map<number, NoteMark>();
    if (step === 'Check') sung?.score.notes.forEach((n) => found.set(n.noteIndex, n.verdict));
    if (step === 'Tap' && tapScore) {
      const played = tune.notes.flatMap((n, i) => (n.fromDo === null ? [] : [i]));
      played.forEach((noteIndex, i) => found.set(noteIndex, tapScore.hits[i] ? 'right' : 'missed'));
    }
    return found;
  }, [step, sung, tapScore, tune]);

  const trace = useMemo(
    () => (step === 'Check' && sung ? traceFor(sung.samples, tune, placement, sung.score.lagSec) : undefined),
    [placement, step, sung, tune]
  );
  const beat = step === 'Sing' ? singBeat : run.state.status === 'running' ? run.state.beat : null;

  // A short screen cannot hold the header too. Show the notes and the button when they matter.
  const staff = useRef<HTMLDivElement>(null);
  const following = beat !== null;
  useEffect(() => {
    if (!following || !staff.current) return;
    const short = window.innerHeight <= 600;
    if (short || staff.current.getBoundingClientRect().top < 0) staff.current.scrollIntoView({ block: 'start' });
  }, [following]);

  const octavesUp = (placement.writtenDoMidi - placement.doMidi) / 12;

  return (
    <>
      <p className="melodia-key">
        Do is {placement.key.replace('b', ' flat')}
        {octavesUp !== 0 &&
          `. Written ${Math.abs(octavesUp) === 1 ? 'an octave' : `${Math.abs(octavesUp)} octaves`} ${octavesUp > 0 ? 'above' : 'below'} your voice`}
      </p>
      <div ref={staff}>
        <TuneStaff
          tune={tune}
          placement={placement}
          showSyllables={showSyllables || step === 'Check'}
          marks={marks}
          beat={beat}
          trace={trace}
        />
      </div>
      <nav className="melodia-steps" aria-label="Steps">
        {STEPS.map((name) => (
          <button
            key={name}
            type="button"
            className="labs-focus-inset"
            aria-current={name === step ? 'step' : undefined}
            disabled={name === 'Check' && !sung}
            onClick={() => go(name)}
          >
            {name}
          </button>
        ))}
      </nav>
      {step === 'Key' && <KeyStep audio={audio} placement={placement} onNext={() => go('Tap')} />}
      {step === 'Tap' && (
        <TapStep
          tune={tune}
          run={run}
          score={tapScore}
          onStart={() => {
            taps.current = [];
            setTapScore(null);
          }}
          onTap={onTap}
          onNext={() => go('Imagine')}
        />
      )}
      {step === 'Imagine' && <ImagineStep tune={tune} run={run} done={imagined} onNext={() => go('Sing')} />}
      {step === 'Sing' && <SingStep audio={audio} tune={tune} onBeat={setSingBeat} onDone={onSung} />}
      {step === 'Check' && sung && (
        <CheckStep
          audio={audio}
          tune={tune}
          placement={placement}
          score={sung.score}
          take={sung.take}
          nextLabel={nextLabel}
          onAgain={() => go('Sing')}
          onNext={onNextTune}
        />
      )}
      {step !== 'Check' && (
        <FormControlLabel
          className="melodia-syllable-switch"
          control={<Checkbox checked={showSyllables} onChange={(_, on) => setShowSyllables(on)} />}
          label="Show syllables"
        />
      )}
    </>
  );
}
