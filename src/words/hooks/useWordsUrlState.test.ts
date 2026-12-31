// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cancelPendingHistoryUpdates,
  flushPendingHistoryUpdates,
} from '../../shared/utils/urlHistory';
import { encodeBase64UrlUtf8 } from '../utils/urlStateCodec';
import {
  APP_DEFAULT_GENERATION_SETTINGS,
  DEFAULT_CHORD_SOUND_TYPE,
  DEFAULT_SECTIONS,
  DEFAULT_SONG_KEY,
  DEFAULT_TIME_SIGNATURE,
  DEFAULT_WORD_RESULT,
} from '../utils/wordsAppDefaults';
import { readWordsLink } from '../utils/wordsLink';
import { useWordsUrlState } from './useWordsUrlState';

const SHARED_SECTIONS = [{ ...DEFAULT_SECTIONS[0], lyrics: 'Tomorrow the guitar' }];
const SHARED_RHYTHM = 'D---T---K---T---';
const song = (sections = SHARED_SECTIONS) =>
  encodeBase64UrlUtf8(JSON.stringify({ sections, songKey: DEFAULT_SONG_KEY }));
/** A link as Words itself writes one. */
const SHARED_LINK = `/words/?song=${song()}&pat64=${encodeBase64UrlUtf8(SHARED_RHYTHM)}`;

/** The hook with the state Words feeds it. `rhythm` is null while the song waits for the dictionary. */
function openWords(link: string, rhythm: string | null) {
  window.history.replaceState({}, '', link);
  return renderHook(
    (props: { rhythm: string | null; lyrics?: string }) => {
      const [sections, setSections] = useState(DEFAULT_SECTIONS);
      const [generationSettings, setGenerationSettings] = useState(APP_DEFAULT_GENERATION_SETTINGS);
      const isDefaultSong = sections === DEFAULT_SECTIONS;
      const ignore = vi.fn();
      useWordsUrlState(
        {
          sections: props.lyrics ? [{ ...sections[0], lyrics: props.lyrics }] : sections,
          songKey: DEFAULT_SONG_KEY,
          notation: isDefaultSong || !props.rhythm ? DEFAULT_WORD_RESULT.notation : props.rhythm,
          generatedNotation: isDefaultSong || !props.rhythm ? DEFAULT_WORD_RESULT.notation : props.rhythm,
          hasRhythm: isDefaultSong || props.rhythm !== null,
          bpm: 100,
          timeSignature: DEFAULT_TIME_SIGNATURE,
          metronomeEnabled: true,
          autoFollowPlayback: true,
          generationSettings,
          drumsVolume: 100,
          chordSoundType: DEFAULT_CHORD_SOUND_TYPE,
          chordVolume: 58,
        },
        {
          setSections,
          setSongKey: ignore,
          setBpm: ignore,
          setLinkRhythm: ignore,
          setTimeSignature: ignore,
          setMetronomeEnabled: ignore,
          setAutoFollowPlayback: ignore,
          setGenerationSettings,
          setDrumsVolume: ignore,
          setChordSoundType: ignore,
          setChordVolume: ignore,
        },
        { current: { lastChangeTime: 0 } }
      );
    },
    { initialProps: { rhythm } as { rhythm: string | null; lyrics?: string } }
  );
}

const addressBar = () => {
  flushPendingHistoryUpdates();
  return `${window.location.pathname}${window.location.search}`;
};

describe('the link of a shared song', () => {
  afterEach(() => {
    cancelPendingHistoryUpdates();
    window.history.replaceState({}, '', '/');
  });

  it('stays as it was when the song opens', () => {
    openWords(SHARED_LINK, SHARED_RHYTHM);
    expect(addressBar()).toBe(SHARED_LINK);
  });

  it('stays as it was while the song waits for the dictionary', () => {
    const { rerender } = openWords(SHARED_LINK, null);
    expect(addressBar()).toBe(SHARED_LINK);
    rerender({ rhythm: SHARED_RHYTHM });
    expect(addressBar()).toBe(SHARED_LINK);
  });

  it('saves an edit made while waiting, without the old rhythm', () => {
    const { rerender } = openWords(SHARED_LINK, null);
    rerender({ rhythm: null, lyrics: 'Tomorrow the piano' });
    const saved = addressBar();
    const edited = [{ ...SHARED_SECTIONS[0], lyrics: 'Tomorrow the piano' }];
    expect(new URL(saved, 'http://labs').searchParams.get('song')).toBe(song(edited));
    expect(saved).not.toContain('pat64');
  });

  it('gains its rhythm without a new history entry, which would trap the Back button', () => {
    const { rerender } = openWords(`/words/?song=${song()}`, null);
    const entries = window.history.length;
    rerender({ rhythm: SHARED_RHYTHM });
    expect(addressBar()).toBe(SHARED_LINK);
    expect(window.history.length).toBe(entries);
  });

  it('gains the rhythm of an edit made while waiting without a second history entry', () => {
    const { rerender } = openWords(SHARED_LINK, null);
    const lyrics = 'Tomorrow the piano';
    rerender({ rhythm: null, lyrics });
    expect(addressBar()).not.toContain('pat64');
    const entries = window.history.length;
    rerender({ rhythm: SHARED_RHYTHM, lyrics });
    expect(addressBar()).toContain(`pat64=${encodeBase64UrlUtf8(SHARED_RHYTHM)}`);
    expect(window.history.length).toBe(entries);
  });

  describe('with VII, which was diminished before a capital meant major', () => {
    const withChords = (chordProgressionInput: string) => [
      { ...SHARED_SECTIONS[0], chordProgressionInput },
    ];
    const chordsIn = (link: string) =>
      readWordsLink(new URL(link, 'http://labs').search).sections[0]!.chordProgressionInput;

    it('opens as vii°, keeps no new history entry, and still does once re-shared', () => {
      const old = `/words/?song=${song(withChords('I, VII | IV'))}`;
      expect(chordsIn(old)).toBe('I, vii° | IV');
      const entries = window.history.length;
      openWords(old, SHARED_RHYTHM);
      const saved = addressBar();
      expect(saved).not.toContain('numerals');
      expect(chordsIn(saved)).toBe('I, vii° | IV');
      expect(window.history.length).toBe(entries);
    });

    it('marks its own link, which opens as major and stays as it was', () => {
      const marked = `/words/?song=${song(withChords('I–VII–IV'))}&numerals=2&pat64=${encodeBase64UrlUtf8(SHARED_RHYTHM)}`;
      expect(chordsIn(marked)).toBe('I–VII–IV');
      openWords(marked, SHARED_RHYTHM);
      expect(addressBar()).toBe(marked);
    });

    it('leaves chord names alone', () => {
      const link = `/words/?song=${song(withChords('Bdim-Cb-E#'))}&pat64=${encodeBase64UrlUtf8(SHARED_RHYTHM)}`;
      expect(chordsIn(link)).toBe('Bdim-Cb-E#');
      openWords(link, SHARED_RHYTHM);
      expect(addressBar()).toBe(link);
    });
  });
});
