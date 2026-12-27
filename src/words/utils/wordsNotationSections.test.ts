import { describe, expect, it } from 'vitest';
import { buildNotationSectionScores, placePlaybackInSections } from './wordsChordExportText';
import {
  buildChordLabelsByMeasure,
  buildChordStyleByMeasure,
  buildEffectiveSections,
  buildSectionDisplayNames,
  buildSectionProgressions,
  buildSectionRenderPlans,
} from './wordsSectionPlans';
import { APP_DEFAULT_GENERATION_SETTINGS, DEFAULT_SECTIONS } from './wordsAppDefaults';

const TIME_SIGNATURE = { numerator: 4, denominator: 4 };

function defaultSongScores() {
  const sections = buildEffectiveSections(DEFAULT_SECTIONS);
  const progressions = buildSectionProgressions(sections, 'C');
  const plans = buildSectionRenderPlans(
    sections,
    progressions,
    APP_DEFAULT_GENERATION_SETTINGS,
    TIME_SIGNATURE,
    '_'.repeat(16)
  );
  const measureCount = plans.reduce((sum, plan) => sum + plan.totalMeasureCount, 0);
  return buildNotationSectionScores({
    sectionRenderPlans: plans,
    timeSignature: TIME_SIGNATURE,
    hitMap: new Map(),
    chordLabelsByMeasure: buildChordLabelsByMeasure(measureCount, plans, progressions, 'C'),
    chordStyleByMeasure: buildChordStyleByMeasure(plans),
    sectionDisplayNames: buildSectionDisplayNames(sections),
    parsedMeasureCount: measureCount,
  });
}

describe('placePlaybackInSections', () => {
  const scores = defaultSongScores();
  const [verse, chorus] = scores;
  const placeAt = (measureIndex: number) =>
    placePlaybackInSections(scores, {
      currentNote: { measureIndex, noteIndex: 2 },
      currentMetronomeBeat: { measureIndex, positionInSixteenths: 4, isDownbeat: false },
      activeChordMeasure: measureIndex,
      activeSectionLoopId: chorus.id,
      isPlaying: true,
    });

  it('puts the position in the section it falls in, counted from that section', () => {
    const lastOfVerse = verse.totalMeasureCount - 1;
    expect(chorus.measureNumberOffset).toBe(verse.totalMeasureCount);

    const atVerseEnd = placeAt(lastOfVerse);
    expect(atVerseEnd[0]).toMatchObject({
      isLoopActive: false,
      localCurrentNote: { measureIndex: lastOfVerse, noteIndex: 2 },
      localCurrentMetronomeBeat: { measureIndex: lastOfVerse, positionInSixteenths: 4 },
      localActiveChordMeasure: lastOfVerse,
    });
    expect(atVerseEnd[1]).toMatchObject({
      isLoopActive: true,
      localCurrentNote: null,
      localCurrentMetronomeBeat: null,
      localActiveChordMeasure: null,
    });

    const atChorusStart = placeAt(verse.totalMeasureCount);
    expect(atChorusStart[0]).toMatchObject({ localCurrentNote: null, localActiveChordMeasure: null });
    expect(atChorusStart[1]).toMatchObject({
      localCurrentNote: { measureIndex: 0, noteIndex: 2 },
      localCurrentMetronomeBeat: { measureIndex: 0, positionInSixteenths: 4 },
      localActiveChordMeasure: 0,
    });
  });

  it('keeps every object a score draws from, because a new one redraws it', () => {
    placeAt(0).forEach((block, i) => {
      const score = scores[i];
      for (const drawn of ['rhythm', 'localHitMap', 'localChordLabelsByMeasure', 'localChordStyleByMeasure'] as const) {
        expect(block[drawn], drawn).toBe(score[drawn]);
      }
    });
  });
});
