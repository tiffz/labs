import type { Kit } from './kit';
import { FISH, HEART, PAW } from './marks';
import { GLAZE, LEAF } from './palette';
import { boxOf, place, rect, type Outline, type Shape } from './shapes';

const MARKS: Record<string, Outline[]> = { fish: FISH, heart: HEART, paw: PAW };
const { rose, terracotta, honey, sky, dusk } = GLAZE;

/** One pointed leaf, like the plant's on the bookcase. `lean` is in quarter turns, 0 is straight up. */
function leaf(x: number, y: number, long: number, wide: number, lean: number): Outline {
  const turn = (lean * Math.PI) / 2;
  const at = (across: number, up: number) => [
    x + across * Math.cos(turn) + up * Math.sin(turn),
    y + up * Math.cos(turn) - across * Math.sin(turn),
  ];
  return [
    at(0, 0),
    [...at(-wide * 0.72, long * 0.3), ...at(-wide * 0.6, long * 0.72), ...at(0, long)],
    [...at(wide * 0.6, long * 0.72), ...at(wide * 0.72, long * 0.3), ...at(0, 0)],
  ];
}

export const CATNIP: Kit = {
  name: 'catnip pot',
  scale: 0.71,
  options: {
    size: { pot: 50, small: 24, trough: 26 },
    colour: { terracotta: 32, honey: 24, rose: 24, sky: 13, dusk: 7 },
    plant: { sprout: 25, bushy: 45, tall: 30 },
    mark: { none: 40, heart: 20, paw: 20, fish: 20 },
  },
  sizes: {
    pot: { w: [58, 70], h: [42, 52] },
    small: { w: [42, 50], h: [30, 38] },
    trough: { w: [112, 136], h: [34, 42] },
  },
  tones: { rose, terracotta, honey, sky, dusk },
  clashes: [
    { why: 'A small pot has no room for a picture.', when: (p) => p.size === 'small' && p.mark !== undefined && p.mark !== 'none' },
    { why: 'Two leaves are lost in a trough.', when: (p) => p.size === 'trough' && p.plant === 'sprout' },
    { why: 'A rare colour deserves more than two leaves.', when: (p) => ['sky', 'dusk'].includes(p.colour ?? '') && p.plant === 'sprout' },
  ],

  draw({ picks, w, h }, tone = GLAZE[picks.colour as keyof typeof GLAZE]) {
    const shapes: Shape[] = [];
    const add = (part: Shape['part'], outline: Outline, fill: Shape['fill']) => shapes.push({ part, outline, fill });
    const clumps = picks.size === 'trough' ? 2 : 1;
    const wide = w / clumps;
    const long = Math.min(wide, 62) * { sprout: 0.68, bushy: 0.78, tall: 1.06 }[picks.plant]!;
    for (let i = 0; i < clumps; i++) {
      const x = wide * (i + 0.5);
      const grow = (size: number, lean: number, fill: string) => add('leaf', leaf(x, h - 5, long * size, long * 0.44, lean), fill);
      if (picks.plant === 'sprout') {
        grow(1, -0.32, LEAF[0]);
        grow(1, 0.32, LEAF[1]);
        continue;
      }
      // One wide leaf behind, or specks of floor show between the others.
      if (picks.plant === 'tall') add('leaf', leaf(x, h - 7, long * 0.95, long * 0.62, 0), LEAF[0]);
      // Pairs up the stem, each smaller than the one below.
      const pairs = picks.plant === 'tall' ? [0, 0.34] : [0];
      for (const up of pairs) for (const side of [-1, 1]) add('leaf', leaf(x, h - 5 + long * up, long * (0.8 - up * 0.45), long * 0.38, side * 0.6), LEAF[0]);
      if (picks.plant === 'bushy') for (const side of [-1, 1]) add('leaf', leaf(x, h - 5, long, long * 0.4, side * 0.27), LEAF[1]);
      const top = picks.plant === 'tall' ? 0.6 : 0;
      add('leaf', leaf(x, h - 5 + long * top, long * (picks.plant === 'tall' ? 0.55 : 1.12), long * 0.36, 0), picks.plant === 'tall' ? LEAF[1] : LEAF[0]);
    }
    // Narrower at the foot, like a flowerpot. A trough is nearly straight.
    const foot = picks.size === 'trough' ? 5 : w * 0.12;
    add('face', [[foot + 2, 0], [w - foot - 2, 0], [w - foot, 0, w - foot, 0, w - foot + 0.3, 2], [w - 2, h - 4], [2, h - 4], [foot - 0.3, 2], [foot, 0, foot, 0, foot + 2, 0]], tone.face);
    const picture = MARKS[picks.mark] ?? [];
    if (picture.length > 0) {
      const { bottom, top } = boxOf(picture);
      const k = Math.min(1, (h - 19) / (top - bottom));
      for (const outline of picture) add('mark', place(outline, w / 2, (h - 9) / 2 - ((top + bottom) / 2) * k, k), tone.ink);
    }
    add('rim', rect(-3, h - 10, w + 6, 10, 3), tone.face[0]);
    return shapes;
  },

  spots: ({ w }) => [
    { use: 'by', x: w / 2, y: 0 },
    { use: 'by', x: -120, y: 0 },
    { use: 'by', x: w + 120, y: 0 },
  ],

  describe({ picks }) {
    const plant = { sprout: 'two leaves of catnip', bushy: 'bushy catnip', tall: 'tall catnip' }[picks.plant];
    const pot = { pot: 'pot', small: 'small pot', trough: 'long pot' }[picks.size];
    return `${picks.colour} ${pot} of ${plant}${picks.mark === 'none' ? '' : `, with a ${picks.mark === 'paw' ? 'paw print' : picks.mark}`}`;
  },
};
