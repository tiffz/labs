import type { PhrasingMode } from '../utils/prosodyEngine';
import type { AlignmentStrength } from '../utils/prosodyEngine';
import type { RhythmStyle } from '../utils/prosodyEngineTypes';

export const RHYTHM_STYLE_OPTIONS: Array<{ value: RhythmStyle; label: string; help: string }> = [
  {
    value: 'natural',
    label: 'Natural',
    help: 'Follows the way you say the words. Strong syllables land on the beat, and light ones share it.',
  },
  {
    value: 'groove',
    label: 'Groove',
    help: 'Fits the words to each section\'s drum pattern. The rules below shape how.',
  },
];

export const PHRASING_OPTIONS: Array<{ value: PhrasingMode; label: string; help: string }> = [
  { value: 'repeat', label: 'Repeat', help: 'The same rhythmic template repeats every measure, giving a steady, predictable feel.' },
  { value: 'halfMeasureVariations', label: 'A/B variations', help: 'Splits each measure into two halves and shuffles different half-measure combos across the song for more variety.' },
];

export const ALIGNMENT_HELP = {
  stress: 'Snap stressed syllables toward stronger beats.',
  wordStart: 'Nudge word starts toward beat anchors (can add small rests before words).',
} as const;

export const ALIGNMENT_STRENGTH_OPTIONS = ['light', 'strong'] as const satisfies readonly AlignmentStrength[];
