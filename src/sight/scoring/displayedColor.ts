import { oklch } from 'culori';
import type { ColorState } from '../types';
import { colorStateToHex } from './perceptualScore';

/**
 * The colour a swatch actually shows. An Oklch value outside sRGB is clipped when it becomes a
 * hex, which can change its lightness, chroma and hue. Grade this, not the value asked for, or a
 * learner who reads the screen correctly can be marked wrong.
 */
export function displayedColor(state: ColorState): ColorState {
  const shown = oklch(colorStateToHex(state));
  if (!shown) throw new Error('displayedColor: hex did not parse');
  // A pure gray has no hue; keep the one asked for.
  return { l: shown.l, c: shown.c, h: shown.h ?? state.h };
}
