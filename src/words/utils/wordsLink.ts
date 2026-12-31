import { SOUND_OPTIONS, type SoundType } from '../../shared/music/soundOptions';
import {
  NUMERALS_MARK,
  NUMERALS_PARAM,
  readUnmarkedNumerals,
} from '../../shared/music/chordProgressionText';
import { isValidSongKey, type SongKey } from '../../shared/music/songKeyFormat';
import type { SongSection } from '../../shared/music/songSections';
import type { TimeSignature } from '../../shared/rhythm/types';
import { parseOptionalNumberParam } from '../../shared/utils/urlParams';
import {
  decodeGenerationSettingsJson,
  mergePartialGenerationSettings,
} from './generationSettingsCodec';
import type { WordRhythmGenerationSettings } from './prosodyEngine';
import type { RhythmStyle } from './prosodyEngineTypes';
import { normalizeSectionsSnapshot } from './sectionSnapshot';
import { decodeBase64UrlUtf8 } from './urlStateCodec';
import {
  APP_DEFAULT_GENERATION_SETTINGS,
  DEFAULT_CHORD_SOUND_TYPE,
  DEFAULT_SECTIONS,
  DEFAULT_SONG_KEY,
  DEFAULT_TIME_SIGNATURE,
  GROOVE_GENERATION_SETTINGS,
  TIME_SIGNATURE_OPTIONS,
  URL_PARAM_AUTOFOLLOW,
  URL_PARAM_BPM,
  URL_PARAM_CHORD_KEY,
  URL_PARAM_CHORD_SOUND,
  URL_PARAM_CHORD_VOLUME,
  URL_PARAM_DRUMS_VOLUME,
  URL_PARAM_GENERATION_SETTINGS,
  URL_PARAM_LYRICS,
  URL_PARAM_METRONOME,
  URL_PARAM_PATTERN,
  URL_PARAM_PATTERN_B64,
  URL_PARAM_SECTIONS,
  URL_PARAM_STYLE,
  URL_PARAM_TIME,
} from './wordsAppDefaults';
import { resetTemplatesForTimeSignature } from './wordsTemplateHelpers';

/** Every param a link could hold before styles existed. */
const WORDS_LINK_PARAMS = [
  URL_PARAM_SECTIONS,
  URL_PARAM_LYRICS,
  URL_PARAM_PATTERN,
  URL_PARAM_PATTERN_B64,
  URL_PARAM_GENERATION_SETTINGS,
  URL_PARAM_TIME,
  URL_PARAM_BPM,
  URL_PARAM_METRONOME,
  URL_PARAM_AUTOFOLLOW,
  URL_PARAM_DRUMS_VOLUME,
  URL_PARAM_CHORD_SOUND,
  URL_PARAM_CHORD_VOLUME,
  URL_PARAM_CHORD_KEY,
];

/** Everything a link says about the song. The address leaves out whatever is at its default. */
export type WordsLinkState = {
  sections: SongSection[];
  songKey: SongKey;
  bpm: number;
  timeSignature: TimeSignature;
  metronomeEnabled: boolean;
  autoFollowPlayback: boolean;
  generationSettings: WordRhythmGenerationSettings;
  drumsVolume: number;
  chordSoundType: SoundType;
  chordVolume: number;
};

export const WORDS_LINK_DEFAULTS: Readonly<WordsLinkState> = {
  sections: DEFAULT_SECTIONS,
  songKey: DEFAULT_SONG_KEY,
  bpm: 100,
  timeSignature: DEFAULT_TIME_SIGNATURE,
  metronomeEnabled: true,
  autoFollowPlayback: true,
  generationSettings: APP_DEFAULT_GENERATION_SETTINGS,
  drumsVolume: 100,
  chordSoundType: DEFAULT_CHORD_SOUND_TYPE,
  chordVolume: 58,
};

/**
 * Whether a link's own rhythm belongs to this song: the default words, key and meter, in the Groove
 * settings that every such link was made with.
 */
export function canPlayLinkRhythm(
  song: Pick<WordsLinkState, 'sections' | 'songKey' | 'timeSignature' | 'generationSettings'>
): boolean {
  return (
    song.sections === WORDS_LINK_DEFAULTS.sections &&
    song.songKey === WORDS_LINK_DEFAULTS.songKey &&
    song.timeSignature === WORDS_LINK_DEFAULTS.timeSignature &&
    song.generationSettings === GROOVE_GENERATION_SETTINGS
  );
}

function readSong(param: string): Partial<Pick<WordsLinkState, 'sections' | 'songKey'>> {
  const decoded = decodeBase64UrlUtf8(param);
  if (!decoded) return {};
  try {
    const parsed = JSON.parse(decoded) as { songKey?: SongKey; sections?: SongSection[] };
    return {
      ...(parsed.songKey && isValidSongKey(parsed.songKey) && { songKey: parsed.songKey }),
      ...(Array.isArray(parsed.sections) &&
        parsed.sections.length > 0 && { sections: normalizeSectionsSnapshot(parsed.sections) }),
    };
  } catch {
    return {};
  }
}

function readTimeSignature(param: string | null): TimeSignature | undefined {
  const [numerator, denominator] = (param ?? '').split('/').map(Number);
  return TIME_SIGNATURE_OPTIONS.find(
    (option) => option.numerator === numerator && option.denominator === denominator
  );
}

function readGenerationSettings(param: string | null): WordRhythmGenerationSettings | undefined {
  const decoded = param ? decodeBase64UrlUtf8(param) : null;
  const parsed = decoded ? decodeGenerationSettingsJson(decoded) : null;
  return parsed ? mergePartialGenerationSettings(GROOVE_GENERATION_SETTINGS, parsed) : undefined;
}

/**
 * An address with nothing in it is a new song, so it gets today's default. One that holds anything
 * but names no style is from before styles existed, when every song was Groove.
 */
function readStyle(params: URLSearchParams): RhythmStyle {
  const style = params.get(URL_PARAM_STYLE);
  if (style === 'natural' || style === 'groove') return style;
  return WORDS_LINK_PARAMS.some((name) => params.has(name)) ? 'groove' : 'natural';
}

const readSwitch = (param: string | null, fallback: boolean) =>
  param === '1' || param === '0' ? param === '1' : fallback;

const readNumber = (param: string | null, min: number, max: number, fallback: number) => {
  const value = parseOptionalNumberParam(param);
  return value !== null && value >= min && value <= max ? value : fallback;
};

export type WordsLink = WordsLinkState & {
  rhythm: string | null;
  /** False when the song, lyrics or settings are there but cut short or garbled. */
  isReadable: boolean;
};

/**
 * What a link opens as, in every format Words has written. It answers for every field, so Back and a
 * fresh page load show the same song: a field the link leaves out is the default, not whatever is on
 * screen.
 *
 * `rhythm` is set only when the link holds a rhythm and nothing else about the song. Any other song
 * makes its rhythm from its words, and the one in the link is a copy.
 */
export function readWordsLink(search: string): WordsLink {
  const params = new URLSearchParams(search);
  const defaults = WORDS_LINK_DEFAULTS;

  const songParam = params.get(URL_PARAM_SECTIONS);
  const song = songParam ? readSong(songParam) : {};
  const timeSignature = readTimeSignature(params.get(URL_PARAM_TIME)) ?? defaults.timeSignature;

  // Links from before songs had sections hold only the first one's lyrics.
  const lyricsParam = songParam ? null : params.get(URL_PARAM_LYRICS);
  const lyrics = lyricsParam ? decodeBase64UrlUtf8(lyricsParam) : null;
  const settingsParam = params.get(URL_PARAM_GENERATION_SETTINGS);
  const settings = readGenerationSettings(settingsParam);
  const style = readStyle(params);

  let sections = song.sections;
  if (sections && params.get(NUMERALS_PARAM) !== NUMERALS_MARK) {
    sections = sections.map((section) => {
      const text = section.chordProgressionInput;
      return text ? { ...section, chordProgressionInput: readUnmarkedNumerals(text) } : section;
    });
  }
  if (!sections) {
    sections =
      lyrics === null
        ? defaults.sections
        : defaults.sections.map((section, index) => (index === 0 ? { ...section, lyrics } : section));
    // The link names no templates, and the default song's are in 4/4.
    sections = resetTemplatesForTimeSignature(sections, defaults.timeSignature, timeSignature);
  }

  const keyParam = params.get(URL_PARAM_CHORD_KEY);
  const soundParam = params.get(URL_PARAM_CHORD_SOUND);
  const state: WordsLinkState = {
    sections,
    songKey: keyParam && isValidSongKey(keyParam) ? keyParam : (song.songKey ?? defaults.songKey),
    bpm: readNumber(params.get(URL_PARAM_BPM), 40, 220, defaults.bpm),
    timeSignature,
    metronomeEnabled: readSwitch(params.get(URL_PARAM_METRONOME), defaults.metronomeEnabled),
    autoFollowPlayback: readSwitch(params.get(URL_PARAM_AUTOFOLLOW), defaults.autoFollowPlayback),
    generationSettings:
      style === 'groove'
        ? (settings ?? GROOVE_GENERATION_SETTINGS)
        : settings
          ? { ...settings, style }
          : defaults.generationSettings,
    drumsVolume: readNumber(params.get(URL_PARAM_DRUMS_VOLUME), 0, 100, defaults.drumsVolume),
    chordSoundType:
      SOUND_OPTIONS.find((option) => option.value === soundParam)?.value ?? defaults.chordSoundType,
    chordVolume: readNumber(params.get(URL_PARAM_CHORD_VOLUME), 0, 100, defaults.chordVolume),
  };

  const patternParam = params.get(URL_PARAM_PATTERN_B64);
  const pattern =
    (patternParam ? decodeBase64UrlUtf8(patternParam) : null) ?? params.get(URL_PARAM_PATTERN);
  return {
    ...state,
    rhythm: canPlayLinkRhythm(state) && pattern?.trim() ? pattern : null,
    isReadable:
      !(songParam && !song.sections) &&
      !(lyricsParam && lyrics === null) &&
      !(settingsParam && !settings),
  };
}
