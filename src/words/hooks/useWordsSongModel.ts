import { useMemo } from 'react';
import { parseRhythm } from '../../shared/rhythm/rhythmParser';
import type { PlaybackSettings, TimeSignature } from '../../shared/rhythm/types';
import {
  buildEffectiveChannelGain,
  buildEffectiveDrumPlaybackSettings,
} from '../../shared/music/playbackVolumeMix';
import type { SongKey } from '../../shared/music/songKeyFormat';
import type { SongSection } from '../../shared/music/songSections';
import { createWordsExportAdapter } from '../utils/exportAdapter';
import type { WordRhythmGenerationSettings } from '../utils/prosodyEngine';
import { DEFAULT_WORD_RESULT } from '../utils/wordsAppDefaults';
import { canPlayLinkRhythm } from '../utils/wordsLink';
import {
  buildChordLabelsByMeasure,
  buildChordStyleByMeasure,
  buildEffectiveSections,
  buildSectionDisplayNames,
  buildSectionMeasureRanges,
  buildSectionProgressions,
  buildSectionRenderPlans,
  buildSectionTickRanges,
  type SectionRenderPlan,
} from '../utils/wordsSectionPlans';
import { useSongRhythmStatus } from './useSongRhythmStatus';
import {
  buildAsciiChordChartExportText,
  buildLyricsExportText,
} from '../utils/wordsChordExportText';
import { buildWordsAudioExportFileName, buildWordsChartExportOptions } from '../utils/wordsExportFileName';
import {
  buildBackingPatternRhythm,
  buildBackingTemplateMeasureMap,
  buildTemplatePresets,
} from '../utils/wordsTemplateHelpers';
import {
  buildDarbukaEditUrl,
  buildHitMap,
  estimateSongDuration,
  mergeSectionRenderResults,
} from '../utils/wordsSongDerived';

const NO_PLANS: SectionRenderPlan[] = [];

export function useWordsSongModel(params: {
  sections: SongSection[];
  songKey: SongKey;
  /** The rhythm of a link that holds no song. It belongs to the default song and to no other. */
  linkRhythm: string | null;
  timeSignature: TimeSignature;
  bpm: number;
  metronomeEnabled: boolean;
  generationSettings: WordRhythmGenerationSettings;
  playbackSettings: PlaybackSettings;
  drumsVolume: number;
  drumsMuted: boolean;
  accentMuted: boolean;
  metronomeMuted: boolean;
  masterVolume: number;
  masterMuted: boolean;
  chordVolume: number;
  chordMuted: boolean;
  backingBeatEnabled: boolean;
  backingBeatUseTemplate: boolean;
  backingBeatNotation: string;
}) {
  const {
    sections,
    songKey,
    linkRhythm,
    timeSignature,
    bpm,
    metronomeEnabled,
    generationSettings,
    playbackSettings,
    drumsVolume,
    drumsMuted,
    accentMuted,
    metronomeMuted,
    masterVolume,
    masterMuted,
    chordVolume,
    chordMuted,
    backingBeatEnabled,
    backingBeatUseTemplate,
    backingBeatNotation,
  } = params;

  const templatePresets = useMemo(
    () => buildTemplatePresets(timeSignature),
    [timeSignature]
  );
  const effectiveSections = useMemo(
    () => buildEffectiveSections(sections),
    [sections]
  );
  const sectionDisplayNames = useMemo(
    () => buildSectionDisplayNames(sections),
    [sections]
  );
  const sectionProgressions = useMemo(
    () => buildSectionProgressions(effectiveSections, songKey),
    [effectiveSections, songKey]
  );
  const sixteenthsPerMeasure = Math.max(
    1,
    Math.round((timeSignature.numerator * 16) / timeSignature.denominator)
  );
  const fullMeasureRestNotation = useMemo(
    () => '_'.repeat(sixteenthsPerMeasure),
    [sixteenthsPerMeasure]
  );
  const rhythmStatus = useSongRhythmStatus(effectiveSections);
  const hasRhythm = rhythmStatus === 'ready';
  const sectionRenderPlans = useMemo(
    () =>
      hasRhythm
        ? buildSectionRenderPlans(
            effectiveSections,
            sectionProgressions,
            generationSettings,
            timeSignature,
            fullMeasureRestNotation
          )
        : NO_PLANS,
    [
      hasRhythm,
      effectiveSections,
      generationSettings,
      sectionProgressions,
      timeSignature,
      fullMeasureRestNotation,
    ]
  );
  // Computed with the song, never stored: a render that pairs one song's words with another's rhythm
  // would be saved to the address.
  const generated = useMemo(
    () =>
      hasRhythm
        ? mergeSectionRenderResults(sectionRenderPlans, sixteenthsPerMeasure)
        : DEFAULT_WORD_RESULT,
    [hasRhythm, sectionRenderPlans, sixteenthsPerMeasure]
  );
  const notation =
    linkRhythm !== null && canPlayLinkRhythm(params) ? linkRhythm : generated.notation;
  const parsedRhythm = useMemo(
    () => parseRhythm(notation, timeSignature),
    [notation, timeSignature]
  );
  const sectionMeasureRanges = useMemo(
    () => buildSectionMeasureRanges(sectionRenderPlans),
    [sectionRenderPlans]
  );
  const sectionTickRanges = useMemo(
    () => buildSectionTickRanges(sectionMeasureRanges, sixteenthsPerMeasure),
    [sectionMeasureRanges, sixteenthsPerMeasure]
  );
  const backingPatternRhythm = useMemo(
    () =>
      buildBackingPatternRhythm({
        backingBeatEnabled,
        backingBeatUseTemplate,
        backingBeatNotation,
        timeSignature,
        effectiveSections,
        templatePresets,
      }),
    [
      backingBeatEnabled,
      backingBeatUseTemplate,
      backingBeatNotation,
      timeSignature,
      effectiveSections,
      templatePresets,
    ]
  );
  const backingTemplateMeasureMap = useMemo(
    () =>
      buildBackingTemplateMeasureMap({
        backingBeatEnabled,
        backingBeatUseTemplate,
        sectionRenderPlans,
        timeSignature,
      }),
    [backingBeatEnabled, backingBeatUseTemplate, sectionRenderPlans, timeSignature]
  );
  const chordLabelsByMeasure = useMemo(
    () =>
      buildChordLabelsByMeasure(
        parsedRhythm.measures.length,
        sectionRenderPlans,
        sectionProgressions,
        songKey
      ),
    [parsedRhythm.measures.length, sectionRenderPlans, sectionProgressions, songKey]
  );
  const chordStyleByMeasure = useMemo(
    () => buildChordStyleByMeasure(sectionRenderPlans),
    [sectionRenderPlans]
  );
  const exportAdapter = useMemo(
    () =>
      createWordsExportAdapter({
        parsedRhythm,
        bpm,
        songKey,
        timeSignature,
        chordLabelsByMeasure,
        chordStyleByMeasure,
        exportFileName: buildWordsAudioExportFileName(sections, songKey),
      }),
    [parsedRhythm, bpm, songKey, timeSignature, chordLabelsByMeasure, chordStyleByMeasure, sections]
  );
  const chartPrintExportOptions = useMemo(
    () => buildWordsChartExportOptions(sections),
    [sections]
  );
  const effectivePlaybackSettings = useMemo(
    () =>
      buildEffectiveDrumPlaybackSettings({
        playbackSettings,
        drumsVolume,
        drumsMuted,
        accentMuted,
        metronomeMuted,
        masterVolume,
        masterMuted,
      }),
    [
      playbackSettings,
      drumsVolume,
      drumsMuted,
      accentMuted,
      metronomeMuted,
      masterVolume,
      masterMuted,
    ]
  );
  const effectiveChordVolume = useMemo(
    () =>
      buildEffectiveChannelGain({
        channelVolume: chordVolume,
        channelMuted: chordMuted,
        masterVolume,
        masterMuted,
      }),
    [chordVolume, chordMuted, masterVolume, masterMuted]
  );
  const hitMap = useMemo(
    () => buildHitMap(parsedRhythm, generated.hits),
    [generated.hits, parsedRhythm]
  );
  const darbukaEditUrl = useMemo(
    () => buildDarbukaEditUrl({ notation, timeSignature, bpm, metronomeEnabled }),
    [notation, timeSignature, bpm, metronomeEnabled]
  );
  const lyricsExportText = useMemo(
    () => buildLyricsExportText(effectiveSections, sectionDisplayNames),
    [effectiveSections, sectionDisplayNames]
  );
  const asciiChordChartExportText = useMemo(
    () =>
      buildAsciiChordChartExportText(
        effectiveSections,
        sectionDisplayNames,
        sectionRenderPlans,
        chordLabelsByMeasure,
        songKey,
        sixteenthsPerMeasure
      ),
    [
      effectiveSections,
      sectionDisplayNames,
      sectionRenderPlans,
      chordLabelsByMeasure,
      songKey,
      sixteenthsPerMeasure,
    ]
  );
  const scoreMeasureCount = parsedRhythm.measures.length;
  const estimatedSongDuration = useMemo(
    () => estimateSongDuration(parsedRhythm.measures, bpm),
    [parsedRhythm.measures, bpm]
  );

  return {
    rhythmStatus,
    generated,
    notation,
    parsedRhythm,
    templatePresets,
    effectiveSections,
    sectionDisplayNames,
    sectionRenderPlans,
    sectionTickRanges,
    backingPatternRhythm,
    backingTemplateMeasureMap,
    chordLabelsByMeasure,
    chordStyleByMeasure,
    exportAdapter,
    effectivePlaybackSettings,
    effectiveChordVolume,
    hitMap,
    darbukaEditUrl,
    lyricsExportText,
    asciiChordChartExportText,
    chartPrintExportOptions,
    scoreMeasureCount,
    estimatedSongDuration,
    sixteenthsPerMeasure,
  };
}
