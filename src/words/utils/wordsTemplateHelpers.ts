import {
  getCompatibleStylingStrategies,
  isStrategyCompatibleWithTimeSignature,
} from '../../shared/music/chordStylingCompatibility';
import type { SongSection } from '../../shared/music/songSections';
import { parseRhythm } from '../../shared/rhythm/rhythmParser';
import type { TimeSignature } from '../../shared/rhythm/types';
import {
  getRhythmTemplatePresets,
  getTemplatePresetVariations,
} from '../../shared/rhythm/presetDatabase';
import {
  BACKING_FALLBACK_TEMPLATE,
  SECTION_CREATE_DEFAULTS,
  TEMPLATE_PRESETS,
} from './wordsAppDefaults';
import type { EffectiveSection, SectionRenderPlan } from './wordsSectionPlans';

export type TemplatePresetOption = {
  id: string;
  label: string;
  notation: string;
};

export function buildTemplatePresets(
  timeSignature: TimeSignature
): TemplatePresetOption[] {
  return getRhythmTemplatePresets(timeSignature).map((preset) => ({
    id: preset.id,
    label: preset.label,
    notation: preset.notation,
  }));
}

export function isSameTimeSignature(a: TimeSignature, b: TimeSignature): boolean {
  return a.numerator === b.numerator && a.denominator === b.denominator;
}

/** What a new section starts with. 3/4 has no templates of its own and keeps the 4/4 one. */
export function sectionDefaultsFor(timeSignature: TimeSignature): typeof SECTION_CREATE_DEFAULTS {
  const templateNotation = buildTemplatePresets(timeSignature)[0]?.notation;
  return templateNotation ? { templateNotation } : SECTION_CREATE_DEFAULTS;
}

/**
 * The sections with the first template of a new meter, and chord styles that fit it. Templates belong
 * to a meter, but this throws away the ones people chose, so it is for a change made by hand. A song
 * read from a link already has its own.
 */
export function resetTemplatesForTimeSignature(
  sections: SongSection[],
  from: TimeSignature,
  to: TimeSignature
): SongSection[] {
  const templateNotation = buildTemplatePresets(to)[0]?.notation;
  if (isSameTimeSignature(from, to) || !templateNotation) return sections;
  return sections.map((section) => ({
    ...section,
    templateNotation,
    chordStyleId: isStrategyCompatibleWithTimeSignature(section.chordStyleId, to)
      ? section.chordStyleId
      : (getCompatibleStylingStrategies(to)[0] ?? 'simple'),
  }));
}

export function buildTemplateNotationPool(
  templatePresets: TemplatePresetOption[],
  timeSignature: TimeSignature
): string[] {
  const allNotations: string[] = [];
  templatePresets.forEach((preset) => {
    const variations = getTemplatePresetVariations(preset.id, timeSignature);
    if (variations.length > 0) {
      variations.forEach((variation) => allNotations.push(variation.notation));
    } else {
      allNotations.push(preset.notation);
    }
  });
  const unique = [...new Set(allNotations)];
  return unique.length > 0
    ? unique
    : [templatePresets[0]?.notation ?? BACKING_FALLBACK_TEMPLATE];
}

export function buildBackingPatternRhythm(params: {
  backingBeatEnabled: boolean;
  backingBeatUseTemplate: boolean;
  backingBeatNotation: string;
  timeSignature: TimeSignature;
  effectiveSections: EffectiveSection[];
  templatePresets: TemplatePresetOption[];
}) {
  const {
    backingBeatEnabled,
    backingBeatUseTemplate,
    backingBeatNotation,
    timeSignature,
    effectiveSections,
    templatePresets,
  } = params;
  if (!backingBeatEnabled) return null;
  if (!backingBeatUseTemplate) {
    const parsed = parseRhythm(
      backingBeatNotation || BACKING_FALLBACK_TEMPLATE,
      timeSignature
    );
    return parsed.isValid && parsed.measures.length > 0 ? parsed : null;
  }
  const sourceTemplate =
    effectiveSections[0]?.effectiveTemplateNotation ||
    templatePresets[0]?.notation ||
    TEMPLATE_PRESETS[0]?.notation ||
    BACKING_FALLBACK_TEMPLATE;
  const parsed = parseRhythm(sourceTemplate, timeSignature);
  return parsed.isValid && parsed.measures.length > 0 ? parsed : null;
}

export function buildBackingTemplateMeasureMap(params: {
  backingBeatEnabled: boolean;
  backingBeatUseTemplate: boolean;
  sectionRenderPlans: SectionRenderPlan[];
  timeSignature: TimeSignature;
}): Map<number, Array<{ durationInSixteenths: number; sound: string }>> {
  const map = new Map<
    number,
    Array<{ durationInSixteenths: number; sound: string }>
  >();
  const { backingBeatEnabled, backingBeatUseTemplate, sectionRenderPlans, timeSignature } =
    params;
  if (!backingBeatEnabled || !backingBeatUseTemplate) return map;
  sectionRenderPlans.forEach((plan) => {
    const parsed = parseRhythm(
      plan.section.effectiveTemplateNotation || BACKING_FALLBACK_TEMPLATE,
      timeSignature
    );
    if (!parsed.isValid || parsed.measures.length === 0) return;
    for (let localOffset = 0; localOffset < plan.totalMeasureCount; localOffset += 1) {
      const templateMeasure =
        parsed.measures[localOffset % parsed.measures.length];
      map.set(plan.startMeasure + localOffset, templateMeasure.notes);
    }
  });
  return map;
}
