import type { Kit } from './kit';
import { GLAZE, LEAF } from './palette';
import { boxOf, rect, type Outline, type Shape } from './shapes';

/** One plump leaf. `lean` is in quarter turns, 0 is straight up. */
function leaf(x: number, y: number, long: number, wide: number, lean: number): Outline {
  const turn = (lean * Math.PI) / 2;
  const at = (across: number, up: number) => [
    x + across * Math.cos(turn) + up * Math.sin(turn),
    y + up * Math.cos(turn) - across * Math.sin(turn),
  ];
  return [
    at(0, 0),
    [...at(-wide * 0.72, long * 0.3), ...at(-wide * 0.6, long * 0.78), ...at(0, long)],
    [...at(wide * 0.6, long * 0.78), ...at(wide * 0.72, long * 0.3), ...at(0, 0)],
  ];
}

/** A low pot with a few plump leaves. The first ones had two plants, prints and five colours. */
export const CATNIP: Kit = {
  name: 'catnip pot',
  scale: 0.71,
  options: {
    size: { pot: 60, wide: 40 },
    colour: { terracotta: 100 },
    leaves: { three: 40, four: 30, five: 30 },
    tilt: { left: 50, right: 50 },
  },
  sizes: {
    pot: { w: [70, 86], h: [34, 40] },
    wide: { w: [96, 112], h: [32, 38] },
  },
  tones: { terracotta: GLAZE.terracotta },
  clashes: [{ why: 'Three leaves are lost in a wide pot.', when: (p) => p.size === 'wide' && p.leaves === 'three' }],

  draw({ picks, w, h }) {
    const shapes: Shape[] = [];
    const add = (part: Shape['part'], outline: Outline, fill: Shape['fill']) => shapes.push({ part, outline, fill });
    const long = Math.min(64, w * 0.72);
    const side = picks.tilt === 'left' ? -1 : 1;
    const grow = (size: number, lean: number, fill: string) => {
      const at = (x: number) => leaf(x, h - 6, long * size, long * 0.5, side * lean);
      const x = w / 2 + side * lean * w * 0.34;
      // No leaf reaches past the rim.
      const { left, right } = boxOf([at(x)]);
      add('leaf', at(x + Math.max(0, -3 - left) - Math.max(0, right - w - 3)), fill);
    };
    const leaves: Record<string, [size: number, lean: number][]> = {
      three: [[0.84, -0.42], [0.76, 0.44], [1, 0]],
      four: [[0.7, -0.54], [0.74, 0.54], [1, -0.16], [0.88, 0.18]],
      five: [[0.68, -0.58], [0.68, 0.58], [0.88, -0.28], [0.84, 0.3], [1.04, 0]],
    };
    // Neighbours take turns, so that the leaves do not melt into one bush.
    const paler: Record<string, number[]> = { three: [0, 1], four: [1, 2], five: [2, 3] };
    leaves[picks.leaves].forEach(([size, lean], i) => grow(size, lean, LEAF[paler[picks.leaves].includes(i) ? 1 : 0]));
    const foot = w * 0.12;
    add('face', [[foot + 4, 0], [w - foot - 4, 0], [w - foot, 0, w - foot, 0, w - foot + 0.6, 4], [w - 2, h - 4], [2, h - 4], [foot - 0.6, 4], [foot, 0, foot, 0, foot + 4, 0]], GLAZE.terracotta.face);
    add('rim', rect(-3, h - 10, w + 6, 10, 3), GLAZE.terracotta.face[0]);
    return shapes;
  },

  spots: ({ w }) => [
    { use: 'by', x: w / 2, y: 0 },
    { use: 'by', x: -120, y: 0 },
    { use: 'by', x: w + 120, y: 0 },
  ],

  describe: ({ picks }) => `${picks.size === 'wide' ? 'wide ' : ''}pot of catnip with ${picks.leaves} leaves`,
};
