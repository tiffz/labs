import { describe, expect, it } from 'vitest';
import { LEVEL_TABLE } from '../levels';
import { colorStateToHex } from '../scoring/perceptualScore';
import { challengeForLevel } from '../session/practiceChallenge';
import type { AlbersFlashcardChallenge, ColorState, SightChallenge } from '../types';

/**
 * The answer a level accepts must be the right answer for the colours it shows.
 *
 * The app works in Oklab and the screen shows a hex. This test starts from the hex and measures it
 * in CIELAB, so it shares neither the app's numbers nor its colour space.
 *
 * - CIELAB (D65) L* and C*: the CIE 1976 formulas, https://en.wikipedia.org/wiki/CIELAB_color_space
 * - Warmth: Ou, Luo, Woodcock & Wright (2004) part III, equation 5,
 *   https://gwern.net/doc/psychology/vision/2004-ou.pdf
 * - A ground pushes a colour away from itself in lightness and in hue: Chevreul,
 *   https://en.wikipedia.org/wiki/Michel_Eug%C3%A8ne_Chevreul
 *
 * Covers each level in full but samples its seeds: the app draws one from 0 to 999,999.
 */
/**
 * Seeds that keyed the losing swatch, or showed one colour twice, before the fix.
 *
 * A one-off scan of all 1,000,000 seeds takes about 90 seconds, too long for every run. On
 * 2026-12-29 it found nothing wrong except near ties where colour measures disagree: 61 seeds on
 * level 6 and 15 on level 28.
 */
const ONCE_WRONG = [8865, 51183, 62955, 97254, 114705, 3444, 4150, 14970, 41025, 84017];
const SEEDS = [...ONCE_WRONG, ...Array.from({ length: 2000 }, (_, i) => i * 499)];

interface Lab {
  /** L*, 0 to 100. */
  l: number;
  a: number;
  b: number;
}

function labOfHex(hex: string): Lab {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  const f = (t: number) => (t > (6 / 29) ** 3 ? Math.cbrt(t) : t / (3 * (6 / 29) ** 2) + 4 / 29);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return { l: 116 * y - 16, a: 500 * (x - y), b: 200 * (y - z) };
}

const seen = (state: ColorState): Lab => labOfHex(colorStateToHex(state));
const chroma = (x: Pick<Lab, 'a' | 'b'>) => Math.hypot(x.a, x.b);

/** Oklab from the hex, by the published matrices: https://bottosson.github.io/posts/oklab/ */
function oklabSeen(state: ColorState): Lab {
  const hex = colorStateToHex(state);
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return {
    l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}
const warmth = (x: Lab) =>
  -0.5 + 0.02 * chroma(x) ** 1.07 * Math.cos(Math.atan2(x.b, x.a) - (50 * Math.PI) / 180);

/**
 * Slack for near ties, in L* or C* units. Oklab and CIELAB can order two colours of different hue
 * differently when they are closer than this, so a miss inside it says nothing about the app.
 */
const NEAR_TIE = 5;

function pickedSideIsRight(axis: string, left: Lab, right: Lab, side: 'left' | 'right'): boolean {
  const [measure, sign] = (
    {
      lighter: [(x: Lab) => x.l, 1],
      darker: [(x: Lab) => x.l, -1],
      moreSaturated: [chroma, 1],
      lessSaturated: [chroma, -1],
      warmer: [warmth, 1],
      cooler: [warmth, -1],
    } as Record<string, [(x: Lab) => number, 1 | -1]>
  )[axis]!;
  const lead = (measure(left) - measure(right)) * sign;
  return (side === 'left' ? lead : -lead) > (measure === warmth ? 0 : -NEAR_TIE);
}

function perceivedSide(c: AlbersFlashcardChallenge): 'left' | 'right' {
  const [left, right, target] = [seen(c.left.background), seen(c.right.background), seen(c.left.target)];
  /** How far the ground lies along the asked-for quality; the smaller one lifts the square more. */
  const ground: Record<string, (x: Lab) => number> = {
    perceivedLighter: (x) => x.l,
    perceivedDarker: (x) => -x.l,
    perceivedWarmer: warmth,
    perceivedCooler: (x) => -warmth(x),
  };
  const measure = ground[c.question];
  if (!measure) throw new Error(`no contrast rule for ${c.question} on ${JSON.stringify(target)}`);
  return measure(left) < measure(right) ? 'left' : 'right';
}

/** How much farther from the middle value the keyed swatch sits than its nearest rival. */
function outlierLead(values: number[], outlier: number): number {
  const median = [...values].sort((a, b) => a - b)[2]!;
  const far = values.map((v) => Math.abs(v - median));
  return far[outlier]! - Math.max(...far.filter((_, i) => i !== outlier));
}

/** Empty when the challenge's answer is right for what is on screen. */
function problemWith(c: SightChallenge): string {
  if (c.kind === 'flashcard-isolated') {
    if (colorStateToHex(c.left) === colorStateToHex(c.right)) return `${c.axis}: both ${colorStateToHex(c.left)}`;
    if (c.axis === 'lighter' || c.axis === 'darker') {
      // The space the level grades in, so no slack: the losing side must fail.
      const lead = (oklabSeen(c.left).l - oklabSeen(c.right).l) * (c.axis === 'lighter' ? 1 : -1);
      if ((c.correctSide === 'left' ? lead : -lead) <= 0) return `${c.axis}: keyed the losing side in Oklab`;
    }
    return pickedSideIsRight(c.axis, seen(c.left), seen(c.right), c.correctSide)
      ? ''
      : `${c.axis}: keyed ${c.correctSide}, shown ${colorStateToHex(c.left)} / ${colorStateToHex(c.right)}`;
  }
  if (c.kind === 'flashcard-albers') {
    const same = colorStateToHex(c.left.target) === colorStateToHex(c.right.target);
    if (c.question === 'identity') {
      return (c.correctBinary === 'same') === same ? '' : `identity: keyed ${c.correctBinary}`;
    }
    if (!same) return `${c.question}: the inner squares differ`;
    return perceivedSide(c) === c.correctSide ? '' : `${c.question}: keyed ${c.correctSide}`;
  }
  if (c.kind === 'munsell-slice') {
    const inOklab = c.swatches.map(oklabSeen).map((x) => (c.axis === 'value' ? x.l : chroma(x)));
    if (outlierLead(inOklab, c.outlierIndex) <= 0) return `${c.axis} outlier: keyed a rival in Oklab`;
    const values = c.swatches.map(seen).map((x) => (c.axis === 'value' ? x.l : chroma(x)));
    // Slices share one hue, so lightness has no near-tie excuse.
    return outlierLead(values, c.outlierIndex) > (c.axis === 'value' ? 0 : -NEAR_TIE)
      ? ''
      : `${c.axis} outlier: keyed ${c.outlierIndex}, shown ${c.swatches.map(colorStateToHex).join(' ')}`;
  }
  throw new Error(`no rule for ${c.kind}`);
}

/**
 * Levels with no settled answer to check against, reported to the owner instead:
 * 5 and 7: on close pairs Oklab, CIELAB and the published warm/cool formulas disagree.
 * 11: the app's rule for how a ground changes vividness has no published counterpart.
 */
const NO_SETTLED_RULE = new Set([5, 7, 11]);

const ANSWER_KEY_MODULES = new Set(['flashcard', 'munsell-slice']);
const levels = LEVEL_TABLE.filter((l) => ANSWER_KEY_MODULES.has(l.module) && !NO_SETTLED_RULE.has(l.level));

describe('Sight answer keys match the colours on screen', () => {
  it('covers every level with an answer key that has a settled rule', () => {
    expect(levels.map((l) => l.level)).toEqual([1, 2, 3, 4, 6, 8, 9, 10, 27, 28]);
  });

  it.each(levels.map((l) => [l.level, l.label] as const))('level %i (%s)', (level) => {
    const problems = SEEDS.flatMap((seed) => {
      const problem = problemWith(challengeForLevel(seed, level));
      return problem ? [`seed ${seed} ${problem}`] : [];
    });
    expect(problems).toEqual([]);
  });
});
