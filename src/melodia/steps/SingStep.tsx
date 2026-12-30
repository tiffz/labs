import Button from '@mui/material/Button';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import LabsSelect from '../../shared/components/LabsSelect';
import { MicrophonePitchInput, type MicrophoneDevice } from '../../shared/music/pitch/microphonePitchInput';
import type { LessonAudio, Run, Take } from '../lessonAudio';
import { readMicId, writeMicId } from '../storage';
import { TakeRecorder } from '../takeRecorder';
import type { PitchSample, Tune } from '../types';
import { useTuneRun } from '../useTuneRun';
import StepFrame, { RunStatus } from './StepFrame';

export interface SungTake {
  samples: PitchSample[];
  /** `null` when this browser could not record. The score does not need it. */
  take: Take | null;
}

const MIC_PROBLEMS = {
  denied: 'The mic is blocked. Allow it for this site in your browser settings, then try again.',
  failed: "We couldn't open the mic. Check that it is plugged in and free, then try again.",
};
/** Sound reaches us late, so listen past the last beat. `scoreTake` looks this far for the voice. */
const TAIL_SEC = 0.5;

export default function SingStep({
  audio,
  tune,
  onBeat,
  onDone,
}: {
  audio: LessonAudio;
  tune: Tune;
  onBeat: (beat: number | null) => void;
  onDone: (sung: SungTake) => void;
}): ReactElement {
  const [opening, setOpening] = useState(false);
  const [problem, setProblem] = useState<keyof typeof MIC_PROBLEMS | null>(null);
  const [mics, setMics] = useState<MicrophoneDevice[]>([]);
  const [micId, setMicId] = useState(readMicId);
  const mic = useRef<MicrophonePitchInput | null>(null);
  const recorder = useRef<TakeRecorder | null>(null);
  const live = useRef<Run | null>(null);
  const samples = useRef<PitchSample[]>([]);
  /** Seconds from the start of the recording to the first beat. */
  const tuneStart = useRef(0);
  const mounted = useRef(true);
  /** Goes up when a take starts or is cancelled, so a mic that opens after that is closed again. */
  const attempt = useRef(0);

  const closeMic = () => {
    mic.current?.stop();
    mic.current = null;
    live.current = null;
  };

  const finish = async () => {
    const heard = samples.current;
    const blob = (await recorder.current?.stop()) ?? null;
    recorder.current = null;
    closeMic();
    if (mounted.current) onDone({ samples: heard, take: blob && { blob, tuneStartSec: tuneStart.current } });
  };

  const run = useTuneRun(audio, tune, () => void finish(), TAIL_SEC);
  const active = opening || run.state.status === 'running' || run.state.status === 'starting';

  useEffect(() => {
    onBeat(run.state.status === 'running' ? run.state.beat : null);
  }, [onBeat, run.state]);

  // Leaving the page or the step stops the run. The mic light must go out with it.
  useEffect(() => {
    if (!active) closeMic();
  }, [active]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      void recorder.current?.stop();
      closeMic();
    };
  }, []);

  const cancel = () => {
    attempt.current += 1;
    setOpening(false);
    run.cancel();
  };

  const begin = async () => {
    attempt.current += 1;
    const mine = attempt.current;
    setProblem(null);
    setOpening(true);
    samples.current = [];
    const input = new MicrophonePitchInput({
      onPitchDetected: (_midi, _level, info) => {
        const t = live.current?.position();
        if (t === undefined || t < 0) return;
        samples.current.push({ t, midi: info ? 69 + 12 * Math.log2(info.frequency / 440) : null });
      },
    });
    mic.current = input;
    try {
      // The mic comes first. Asking for it after the count-in would run the tune behind the prompt.
      await input.start(micId);
    } catch (error) {
      input.stop();
      if (!mounted.current || mine !== attempt.current) return;
      closeMic();
      setOpening(false);
      setProblem(error instanceof DOMException && error.name === 'NotAllowedError' ? 'denied' : 'failed');
      return;
    }
    if (!mounted.current || mine !== attempt.current || document.hidden) {
      // The singer left, pressed Stop, or is looking at another tab.
      input.stop();
      if (mounted.current && mine === attempt.current) setOpening(false);
      return;
    }
    const stream = input.getMediaStream();
    recorder.current = new TakeRecorder();
    if (stream) recorder.current.start(stream);
    const recordingFrom = performance.now();
    const started = await run.start();
    if (started) {
      tuneStart.current = (performance.now() - recordingFrom) / 1000 - started.position();
      live.current = started;
    }
    if (!mounted.current || mine !== attempt.current) return;
    setOpening(false);
    setMics(await MicrophonePitchInput.listDevices());
  };

  return (
    <StepFrame
      title="Sing it"
      stage={active ? 'running' : 'ready'}
      actions={
        active ? (
          <Button variant="outlined" onClick={cancel}>
            Stop
          </Button>
        ) : (
          <Button variant="contained" onClick={() => void begin()}>
            Start singing
          </Button>
        )
      }
    >
      {active || run.state.status === 'blocked' ? (
        <RunStatus state={run.state} beatsPerBar={tune.beatsPerBar} now="Sing" />
      ) : (
        <p>Sing the syllables, or just “la”, in any octave. Your singing stays on this device.</p>
      )}
      {problem && <p role="alert">{MIC_PROBLEMS[problem]}</p>}
      {!active && mics.length > 1 && (
        <label className="melodia-mic">
          Mic{' '}
          <LabsSelect
            value={mics.some((m) => m.id === micId) ? micId : 'default'}
            onChange={(event) => {
              setMicId(event.target.value);
              writeMicId(event.target.value);
            }}
          >
            {mics.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </LabsSelect>
        </label>
      )}
    </StepFrame>
  );
}
