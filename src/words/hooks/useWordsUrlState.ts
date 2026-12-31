import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { SoundType } from '../../shared/music/soundOptions';
import {
  needsNumeralsMark,
  NUMERALS_MARK,
  NUMERALS_PARAM,
} from '../../shared/music/chordProgressionText';
import type { SongKey } from '../../shared/music/songKeyFormat';
import type { TimeSignature } from '../../shared/rhythm/types';
import type { SongSection } from '../../shared/music/songSections';
import {
  subscribeToPopState,
  syncUrlWithHistory,
  type UrlRoutingHistoryState,
} from '../../shared/utils/urlRouting';
import {
  cancelPendingHistoryUpdates,
  getChangedQueryParams,
  throttledReplaceState,
} from '../../shared/utils/urlHistory';
import { encodeGenerationSettingsJson } from '../utils/generationSettingsCodec';
import { encodeBase64UrlUtf8 } from '../utils/urlStateCodec';
import type { WordRhythmGenerationSettings } from '../utils/prosodyEngine';
import { isSameTimeSignature } from '../utils/wordsTemplateHelpers';
import {
  readWordsLink,
  WORDS_LINK_DEFAULTS,
  type WordsLink,
  type WordsLinkState,
} from '../utils/wordsLink';
import {
  URL_HISTORY_DEBOUNCE_MS,
  URL_HISTORY_REPLACE_DEBOUNCE_PARAMS,
  URL_PARAM_AUTOFOLLOW,
  URL_PARAM_BPM,
  URL_PARAM_CHORD_KEY,
  URL_PARAM_CHORD_SOUND,
  URL_PARAM_CHORD_VOLUME,
  URL_PARAM_DRUMS_VOLUME,
  URL_PARAM_GENERATION_SETTINGS,
  URL_PARAM_METRONOME,
  URL_PARAM_PATTERN_B64,
  URL_PARAM_SECTIONS,
  URL_PARAM_STYLE,
  URL_PARAM_TIME,
} from '../utils/wordsAppDefaults';

export type WordsUrlStateSetters = {
  setSections: React.Dispatch<React.SetStateAction<SongSection[]>>;
  setSongKey: React.Dispatch<React.SetStateAction<SongKey>>;
  setBpm: React.Dispatch<React.SetStateAction<number>>;
  setLinkRhythm: React.Dispatch<React.SetStateAction<string | null>>;
  setTimeSignature: React.Dispatch<React.SetStateAction<TimeSignature>>;
  setMetronomeEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  setAutoFollowPlayback: React.Dispatch<React.SetStateAction<boolean>>;
  setGenerationSettings: React.Dispatch<
    React.SetStateAction<WordRhythmGenerationSettings>
  >;
  setDrumsVolume: React.Dispatch<React.SetStateAction<number>>;
  setChordSoundType: React.Dispatch<React.SetStateAction<SoundType>>;
  setChordVolume: React.Dispatch<React.SetStateAction<number>>;
};

const LINK_FIELDS = Object.keys(WORDS_LINK_DEFAULTS) as Array<keyof WordsLinkState>;

export function useWordsUrlState(
  state: WordsLinkState & {
    notation: string;
    /** The rhythm the song's words make. `notation` differs when it came from a link. */
    generatedNotation: string;
    /** False while the song waits for the dictionary, when `notation` is not this song's rhythm. */
    hasRhythm: boolean;
  },
  setters: WordsUrlStateSetters,
  urlHistoryStateRef: RefObject<UrlRoutingHistoryState>
): void {
  /** What the address last opened as; null until it has been read. */
  const [opened, setOpened] = useState<WordsLink | null>(null);
  const isAsOpened =
    opened !== null && LINK_FIELDS.every((field) => state[field] === opened[field]);
  /**
   * The opened link that has been edited since. A song edited back to how it opened is not unedited:
   * the step between must keep its entry.
   */
  const editedRef = useRef<WordsLink | null>(null);
  const settersRef = useRef(setters);
  settersRef.current = setters;

  const openAddress = useCallback(() => {
    const link = readWordsLink(window.location.search);
    setOpened(link);
    const set = settersRef.current;
    set.setSections(link.sections);
    set.setSongKey(link.songKey);
    set.setBpm(link.bpm);
    set.setTimeSignature(link.timeSignature);
    set.setMetronomeEnabled(link.metronomeEnabled);
    set.setAutoFollowPlayback(link.autoFollowPlayback);
    set.setGenerationSettings(link.generationSettings);
    set.setDrumsVolume(link.drumsVolume);
    set.setChordSoundType(link.chordSoundType);
    set.setChordVolume(link.chordVolume);
    set.setLinkRhythm(link.rhythm);
  }, []);

  // Before paint, or a shared link shows the default song for a frame.
  useLayoutEffect(openAddress, [openAddress]);
  useEffect(() => subscribeToPopState(openAddress), [openAddress]);

  useEffect(() => {
    if (!opened) return;
    if (!isAsOpened) editedRef.current = opened;
    const isUnedited = editedRef.current !== opened;
    // A quick edit replaces the entry before it, which must not be the song that was just opened.
    if (isUnedited) urlHistoryStateRef.current.lastChangeTime = 0;
    const params = new URLSearchParams();
    const generationSettingsJson = encodeGenerationSettingsJson(
      state.generationSettings
    );
    const defaultGenerationSettingsJson = encodeGenerationSettingsJson(
      WORDS_LINK_DEFAULTS.generationSettings
    );
    const hasOwnSong =
      JSON.stringify(state.sections) !== JSON.stringify(WORDS_LINK_DEFAULTS.sections) ||
      state.songKey !== WORDS_LINK_DEFAULTS.songKey;
    const hasOwnSettings = generationSettingsJson !== defaultGenerationSettingsJson;
    const hasOwnMeter = !isSameTimeSignature(state.timeSignature, WORDS_LINK_DEFAULTS.timeSignature);
    if (hasOwnSong) {
      params.set(
        URL_PARAM_SECTIONS,
        encodeBase64UrlUtf8(JSON.stringify({ sections: state.sections, songKey: state.songKey }))
      );
      if (state.sections.some((section) => needsNumeralsMark(section.chordProgressionInput ?? ''))) {
        params.set(NUMERALS_PARAM, NUMERALS_MARK);
      }
    }
    // The default song's rhythm goes without saying, unless a link gave it another one.
    const hasOwnRhythm =
      hasOwnSong || hasOwnSettings || hasOwnMeter || state.notation !== state.generatedNotation;
    if (state.hasRhythm && hasOwnRhythm) {
      params.set(URL_PARAM_PATTERN_B64, encodeBase64UrlUtf8(state.notation));
    }
    if (state.bpm !== WORDS_LINK_DEFAULTS.bpm) params.set(URL_PARAM_BPM, String(state.bpm));
    if (hasOwnMeter) {
      params.set(
        URL_PARAM_TIME,
        `${state.timeSignature.numerator}/${state.timeSignature.denominator}`
      );
    }
    if (!state.metronomeEnabled) params.set(URL_PARAM_METRONOME, '0');
    if (!state.autoFollowPlayback) params.set(URL_PARAM_AUTOFOLLOW, '0');
    if (hasOwnSettings) {
      params.set(
        URL_PARAM_GENERATION_SETTINGS,
        encodeBase64UrlUtf8(generationSettingsJson)
      );
    }
    if (state.drumsVolume !== WORDS_LINK_DEFAULTS.drumsVolume) {
      params.set(URL_PARAM_DRUMS_VOLUME, String(state.drumsVolume));
    }
    if (state.chordSoundType !== WORDS_LINK_DEFAULTS.chordSoundType) {
      params.set(URL_PARAM_CHORD_SOUND, state.chordSoundType);
    }
    if (state.chordVolume !== WORDS_LINK_DEFAULTS.chordVolume) {
      params.set(URL_PARAM_CHORD_VOLUME, String(state.chordVolume));
    }
    if (state.songKey !== WORDS_LINK_DEFAULTS.songKey)
      params.set(URL_PARAM_CHORD_KEY, state.songKey);
    // A link that holds anything but names no style opens as Groove, as links from before styles do.
    const { style } = state.generationSettings;
    if (style === 'natural' ? params.size > 0 : params.size === 0) params.set(URL_PARAM_STYLE, style);
    if (!state.hasRhythm) {
      // A shared link already carries its song's rhythm. Leave it there until the song changes.
      const current = new URLSearchParams(window.location.search);
      current.delete(URL_PARAM_PATTERN_B64);
      if (current.toString() === params.toString()) {
        cancelPendingHistoryUpdates();
        return;
      }
    }
    const nextUrl =
      params.size > 0
        ? `${window.location.pathname}?${params.toString()}`
        : window.location.pathname;
    const changedParams = getChangedQueryParams(window.location.search, nextUrl);
    const onlyRhythmChanged = changedParams.size === 1 && changedParams.has(URL_PARAM_PATTERN_B64);
    if (onlyRhythmChanged || isUnedited) {
      // The song's rhythm has arrived, or its link is in an older format. That is no step of the
      // user's, and pushing it would trap Back: each time it returned here the app would push again,
      // and drop the songs ahead of it.
      cancelPendingHistoryUpdates();
      // A link that cannot be read may be the only copy of a song, so leave it as it came.
      const mayRewrite = opened.isReadable || !isUnedited;
      if (changedParams.size > 0 && mayRewrite) throttledReplaceState(nextUrl);
      return;
    }
    syncUrlWithHistory(nextUrl, urlHistoryStateRef.current, {
      debounceMs: URL_HISTORY_DEBOUNCE_MS,
      replaceDebounceParams: URL_HISTORY_REPLACE_DEBOUNCE_PARAMS,
    });
  }, [
    opened,
    isAsOpened,
    state.sections,
    state.songKey,
    state.notation,
    state.generatedNotation,
    state.hasRhythm,
    state.bpm,
    state.timeSignature,
    state.metronomeEnabled,
    state.autoFollowPlayback,
    state.generationSettings,
    state.drumsVolume,
    state.chordSoundType,
    state.chordVolume,
    urlHistoryStateRef,
  ]);
}
