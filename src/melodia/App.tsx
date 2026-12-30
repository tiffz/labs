import Button from '@mui/material/Button';
import { useEffect, useState, type ReactElement } from 'react';
import LabsSelect from '../shared/components/LabsSelect';
import SkipToMain from '../shared/components/SkipToMain';
import { createAppAnalytics } from '../shared/utils/analytics';
import { LESSONS } from './curriculum/lessons';
import { LessonAudio } from './lessonAudio';
import LessonScreen from './LessonScreen';
import type { TakeScore } from './scoring/scoreTake';
import {
  readDone,
  readRange,
  readTuneId,
  writeDone,
  writeRange,
  writeTuneId,
} from './storage';
import type { VoiceRange } from './types';
import VoiceSetup from './VoiceSetup';

const analytics = createAppAnalytics('melodia');

const ALL_TUNES = LESSONS.flatMap((lesson) => lesson.tunes.map((tune, i) => ({ lesson, tune, number: i + 1 })));

export default function App(): ReactElement {
  const [audio] = useState(() => new LessonAudio());
  const [range, setRange] = useState(readRange);
  const [choosingVoice, setChoosingVoice] = useState(false);
  const [done, setDone] = useState(readDone);
  const [index, setIndex] = useState(() => Math.max(0, ALL_TUNES.findIndex((t) => t.tune.id === readTuneId())));

  useEffect(() => () => audio.close(), [audio]);

  const { lesson, tune, number } = ALL_TUNES[index]!;
  const next = ALL_TUNES[index + 1];

  const open = (to: number) => {
    setIndex(to);
    writeTuneId(ALL_TUNES[to]!.tune.id);
  };

  /** Opens the lesson at the first tune not yet sung right, or at its first if they all are. */
  const openLesson = (lessonId: string) => {
    const inLesson = ALL_TUNES.map((t, i) => ({ ...t, i })).filter((t) => t.lesson.id === lessonId);
    open((inLesson.find((t) => !done.includes(t.tune.id)) ?? inLesson[0]!).i);
  };

  const onScored = (score: TakeScore) => {
    analytics.trackEvent('take_scored', { tune: tune.id, right: score.right, total: score.total });
    if (score.right < score.total || done.includes(tune.id)) return;
    const updated = [...done, tune.id];
    setDone(updated);
    writeDone(updated);
  };

  const onVoice = (chosen: VoiceRange) => {
    writeRange(chosen);
    setRange(chosen);
    setChoosingVoice(false);
  };

  return (
    <div className="melodia-app">
      <SkipToMain />
      <main id="main" className="melodia-main">
        {!range || choosingVoice ? (
          <VoiceSetup onDone={onVoice} onKeep={range ? () => setChoosingVoice(false) : undefined} />
        ) : (
          <>
            <header className="melodia-header">
              <h1>Melodia</h1>
              <LabsSelect
                wrapperClassName="melodia-lesson-select"
                aria-label="Lesson"
                value={lesson.id}
                onChange={(event) => openLesson(event.target.value)}
              >
                {LESSONS.map((l, i) => (
                  <option key={l.id} value={l.id}>
                    {i + 1}. {l.title}
                  </option>
                ))}
              </LabsSelect>
            </header>
            <p className="melodia-goal">
              {lesson.goal}{' '}
              <span className="melodia-tune-count">
                Tune {number} of {lesson.tunes.length}
              </span>
            </p>
            <LessonScreen
              key={tune.id}
              audio={audio}
              tune={tune}
              range={range}
              number={number}
              nextLabel={!next ? 'Back to start' : next.lesson === lesson ? 'Next tune' : 'Next lesson'}
              onScored={onScored}
              onNextTune={() => open(next ? index + 1 : 0)}
            />
            <footer className="melodia-footer">
              <Button size="small" onClick={() => setChoosingVoice(true)}>
                Change voice
              </Button>
            </footer>
          </>
        )}
      </main>
    </div>
  );
}
