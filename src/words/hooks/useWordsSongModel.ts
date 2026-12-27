import { useLayoutEffect, useMemo, useState } from 'react';
import { parseRhythm } from '../../shared/rhythm/rhythmParser';
import type { PlaybackSettings, TimeSignature } from '../../shared/rhythm/types';
import {
  buildEffectiveChannelGain,
  buildEffectiveDrumPlaybackSettings,
} from '../../shared/music/playbackVolumeMix';
import type { SongKey } from '../../shared/music/songKeyFormat';
import type { SongSection } from '../../shared/music/songSections';
import { createWordsExportAdapter } from '../utils/exportAdapter';
import type { WordRhythmGenerationSettings, WordRhythmResult } from '../utils/prosodyEngine';
import { DEFAULT_WORD_RESULT } from '../utils/wordsAppDefaults';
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
  notation: string;
  setNotation: React.Dispatch<React.SetStateAction<string>>;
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
    notation,
    setNotation,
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

  const [generated, setGenerated] = useState<WordRhythmResult>(() => DEFAULT_WORD_RESULT);

  const parsedRhythm = useMemo(
    () => parseRhythm(notation, timeSignature),
    [notation, timeSignature]
  );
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

  // Before paint, or the new score shows for a frame with the last song's syllables.
  useLayoutEffect(() => {
    if (!hasRhythm) return;
    const mergedResult = mergeSectionRenderResults(sectionRenderPlans, sixteenthsPerMeasure);
    setGenerated(mergedResult);
    setNotation(mergedResult.notation);
  }, [hasRhythm, sectionRenderPlans, sixteenthsPerMeasure, setNotation]);

  return {
    rhythmStatus,
    generated,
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
