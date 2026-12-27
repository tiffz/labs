// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SoundType } from '../../shared/music/soundOptions';
import { IDLE_SAMPLED_PIANO_LOAD_STATE } from '../../shared/music/sampledPianoLoadState';
import { parseRhythm } from '../../shared/rhythm/rhythmParser';
import { useWordsChordPlayback, type WordsChordPlaybackRefs } from './useWordsChordPlayback';

const audio = vi.hoisted(() => ({ samplesReady: false, played: [] as string[] }));

vi.mock('../../shared/playback/instruments/salamanderPianoSamplePool', () => ({
  isSalamanderPianoReady: () => audio.samplesReady,
}));

vi.mock('../../shared/playback/instruments', () => {
  const instrument = (name: string) =>
    class {
      connect() {}
      disconnect() {}
      stopAll() {}
      isReady() {
        return audio.samplesReady;
      }
      /** Like the real pool, never settles while the samples are still downloading. */
      loadSamples() {
        return audio.samplesReady ? Promise.resolve(true) : new Promise<boolean>(() => {});
      }
      playNote() {
        if (audio.played.at(-1) !== name) audio.played.push(name);
      }
    };
  return {
    SampledPiano: instrument('sampled'),
    PianoSynthesizer: instrument('synth'),
    SimpleSynthesizer: instrument('wave'),
  };
});

const timeSignature = { numerator: 4, denominator: 4 };
const parsedRhythm = parseRhythm('D---T---K---T---|D---T---K---T---', timeSignature);
const chordLabelsByMeasure = new Map([[0, 'C'], [1, 'G']]);
const chordStyleByMeasure = new Map();

function playFrom(chordSoundType: SoundType) {
  const refs = {
    chordAudioContextRef: { current: null },
    chordSampledPianoRef: { current: null },
    chordInstrumentRef: { current: null },
    chordInstrumentTypeRef: { current: null },
    lastChordMeasureRef: { current: null },
  } as WordsChordPlaybackRefs;
  return renderHook(
    ({ measureIndex }) =>
      useWordsChordPlayback({
        isPlaying: true,
        chordLabelsByMeasure,
        chordStyleByMeasure,
        currentMetronomeBeat: { measureIndex, positionInSixteenths: 0, isDownbeat: true },
        currentNote: null,
        parsedRhythm,
        bpm: 100,
        timeSignature,
        effectiveChordVolume: 0.5,
        chordSoundType,
        sampledPianoLoad: IDLE_SAMPLED_PIANO_LOAD_STATE,
        setSampledPianoLoad: vi.fn(),
        refs,
      }),
    { initialProps: { measureIndex: 0 } }
  );
}

describe('useWordsChordPlayback', () => {
  beforeEach(() => {
    audio.samplesReady = false;
    audio.played = [];
    vi.stubGlobal(
      'AudioContext',
      class {
        state = 'running';
        currentTime = 0;
        destination = {};
        close() {
          return Promise.resolve();
        }
      }
    );
  });

  it('plays the synth while the piano samples download, then the piano', async () => {
    const { rerender } = playFrom('piano-sampled');
    await waitFor(() => expect(audio.played).toEqual(['synth']));

    audio.samplesReady = true;
    rerender({ measureIndex: 1 });
    await waitFor(() => expect(audio.played).toEqual(['synth', 'sampled']));
  });

  it('keeps the synth for someone who chose it', async () => {
    audio.samplesReady = true;
    playFrom('piano');
    await waitFor(() => expect(audio.played).toEqual(['synth']));
  });
});
