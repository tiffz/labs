import { getLevelConfig } from '../levels';
import type { PracticeGenConstraints } from '../progress/types';
import { displayedColor } from '../scoring/displayedColor';
import { clampColorState } from '../scoring/perceptualScore';
import type { ColorState, MunsellSliceChallenge, MunsellSliceAxis } from '../types';
import { createRng } from './rng';

function pickInRange(rng: () => number, min: number, max: number): number {
  return min + rng() * (max - min);
}

function rollSlice(
  rng: () => number,
  axis: MunsellSliceAxis,
  constraints?: PracticeGenConstraints,
): { swatches: ColorState[]; outlierIndex: number } {
  const hue = constraints?.hueRange
    ? pickInRange(rng, constraints.hueRange[0], constraints.hueRange[1])
    : pickInRange(rng, 10, 340);
  const baseL = pickInRange(rng, 0.38, 0.68);
  const baseC = pickInRange(rng, 0.08, 0.22);

  const swatches: ColorState[] = [];
  for (let i = 0; i < 5; i++) {
    swatches.push(
      clampColorState({
        h: hue + pickInRange(rng, -4, 4),
        l: axis === 'value' ? baseL + pickInRange(rng, -0.04, 0.04) : baseL,
        c: axis === 'chroma' ? baseC + pickInRange(rng, -0.03, 0.03) : baseC,
      }),
    );
  }

  const outlierIndex = Math.floor(rng() * 5);
  const outlier = swatches[outlierIndex]!;
  swatches[outlierIndex] =
    axis === 'value'
      ? clampColorState({ ...outlier, l: outlier.l + (rng() < 0.5 ? 0.14 : -0.14) })
      : clampColorState({ ...outlier, c: outlier.c + (rng() < 0.5 ? 0.1 : -0.1) });

  return { swatches: swatches.map(displayedColor), outlierIndex };
}

/** Lead the keyed swatch needs over the next one, in Oklab lightness or chroma. */
const MIN_OUTLIER_LEAD = 0.02;

/** True when the keyed swatch, as displayed, sits clearly farthest from the middle of the row. */
function outlierStandsOut(swatches: ColorState[], outlierIndex: number, axis: MunsellSliceAxis): boolean {
  const values = swatches.map((s) => (axis === 'value' ? s.l : s.c));
  const median = [...values].sort((a, b) => a - b)[2]!;
  const distances = values.map((v) => Math.abs(v - median));
  return distances.every((d, i) => i === outlierIndex || d + MIN_OUTLIER_LEAD <= distances[outlierIndex]!);
}

const MAX_SLICE_ATTEMPTS = 48;

export function generateMunsellSliceChallenge(
  seed: number,
  level: number,
  constraints?: PracticeGenConstraints,
): MunsellSliceChallenge {
  const rng = createRng(seed);
  const axis: MunsellSliceAxis = level % 2 === 0 ? 'chroma' : 'value';

  // Vivid colours clip on screen, which can flatten the outlier. Roll again when that happens.
  let slice = rollSlice(rng, axis, constraints);
  for (
    let attempt = 1;
    attempt < MAX_SLICE_ATTEMPTS && !outlierStandsOut(slice.swatches, slice.outlierIndex, axis);
    attempt += 1
  ) {
    slice = rollSlice(rng, axis, constraints);
  }

  void getLevelConfig(level);
  return { kind: 'munsell-slice', seed, axis, ...slice };
}
