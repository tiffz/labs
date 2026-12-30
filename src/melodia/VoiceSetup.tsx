import Button from '@mui/material/Button';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { MicrophonePitchInput } from '../shared/music/pitch/microphonePitchInput';
import { readMicId } from './storage';
import type { VoiceRange } from './types';
import { rangeFromNote } from './rangeFromNote';

const VOICES: { name: string; notes: string; range: VoiceRange }[] = [
  { name: 'Low', notes: 'C3 to C4', range: { low: 48, high: 60 } },
  { name: 'Medium', notes: 'G3 to G4', range: { low: 55, high: 67 } },
  { name: 'High', notes: 'C4 to C5', range: { low: 60, high: 72 } },
];
const LISTEN_MS = 2500;

export default function VoiceSetup({
  onDone,
  onKeep,
}: {
  onDone: (range: VoiceRange) => void;
  /** Goes back with nothing changed. Absent on the first visit, when there is nothing to keep. */
  onKeep?: () => void;
}): ReactElement {
  const [listening, setListening] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const mic = useRef<MicrophonePitchInput | null>(null);
  const timer = useRef(0);

  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      mic.current?.stop();
      mic.current = null;
    },
    []
  );

  const listen = async () => {
    setProblem(null);
    setListening(true);
    const pitches: number[] = [];
    const input = new MicrophonePitchInput({
      onPitchDetected: (_midi, _level, info) => {
        if (info) pitches.push(69 + 12 * Math.log2(info.frequency / 440));
      },
    });
    mic.current = input;
    try {
      await input.start(readMicId());
    } catch {
      setListening(false);
      setProblem("We couldn't open the mic. Pick a voice below for now.");
      return;
    }
    // Setup closed while the browser was asking.
    if (mic.current !== input) {
      input.stop();
      return;
    }
    timer.current = window.setTimeout(() => {
      input.stop();
      setListening(false);
      const range = rangeFromNote(pitches);
      if (range) onDone(range);
      else setProblem("We couldn't hear a steady note. Try again, or pick a voice below.");
    }, LISTEN_MS);
  };

  return (
    <section className="melodia-setup" aria-labelledby="melodia-title">
      <h1 id="melodia-title">Melodia</h1>
      <p>Learn to sing a tune you&apos;ve never heard, straight from the page. 10 minutes a day is plenty.</p>
      <h2>Find your voice</h2>
      <p>Hum a note that feels easy, and hold it. We&apos;ll choose keys that fit.</p>
      <Button variant="contained" onClick={() => void listen()} disabled={listening}>
        {listening ? 'Listening…' : 'Hum a note'}
      </Button>
      <p role={problem ? 'alert' : undefined} className="melodia-setup-status">
        {problem ?? 'Or pick the voice closest to yours.'}
      </p>
      <div className="melodia-voices">
        {VOICES.map(({ name, notes, range }) => (
          <Button key={name} variant="outlined" onClick={() => onDone(range)}>
            {name}
            <span className="melodia-voice-notes">{notes}</span>
          </Button>
        ))}
      </div>
      {onKeep && <Button onClick={onKeep}>Keep my voice</Button>}
    </section>
  );
}
