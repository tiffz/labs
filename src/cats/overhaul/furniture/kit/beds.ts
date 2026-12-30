import { mix } from './color';
import type { Kit } from './kit';
import { CUSHION, GLAZE } from './palette';
import { oval, type Outline, type Shape } from './shapes';

const { rose, terracotta, honey, sky } = GLAZE;
/** The quarter-circle number for curves. */
const ROUND = 0.5523;

/** A sister of the round bed in `art/CatBed.tsx`, as wide, for everyone who buys a second. */
export const BEDS: Kit = {
  name: 'bed',
  scale: 0.71,
  options: {
    size: { wide: 100 },
    colour: { terracotta: 34, honey: 30, rose: 22, sky: 14 },
    back: { plain: 88, ears: 12 },
  },
  sizes: {
    wide: { w: [230, 246], h: [84, 92] },
  },
  tones: { rose, terracotta, honey, sky },
  clashes: [],

  draw({ picks, w, h }, tone = GLAZE[picks.colour as keyof typeof GLAZE]) {
    const shapes: Shape[] = [];
    const add = (part: Shape['part'], outline: Outline, fill: Shape['fill']) => shapes.push({ part, outline, fill });
    const [x, y] = [w / 2, h * 0.55];
    const [across, deep] = [w * 0.41, w * 0.081];
    // The back has the front's top colour, so the ring has no seam where they meet.
    const back = tone.face[0];
    add('pad', oval(x, y, x, h - y), back);
    add('opening', oval(x, y, across, deep), mix(tone.face[1], tone.band, 0.42));
    // A plump cushion, tinted. A thin cream one looked like teeth, and a pale one like the floor.
    add('inside', oval(x, y - deep * 0.12, across * 0.96, deep * 0.9), mix(tone.face[0], CUSHION, 0.35));
    // At the two ends and before the cat, which hides the rest of the back.
    if (picks.back === 'ears')
      for (const side of [-1, 1]) add('flap', [[x + side * w * 0.5, y - 4], [x + side * w * 0.45, y + w * 0.15], [x + side * w * 0.37, y - w * 0.05]], back);
    // The front lip follows the hole all the way round. A straighter one looked like a mouth.
    const [l, r] = [x - across, x + across];
    add('face', [
      [0, y],
      [0, y + 11, l, y + 11, l, y],
      [l, y - deep * ROUND, x - across * ROUND, y - deep, x, y - deep],
      [x + across * ROUND, y - deep, r, y - deep * ROUND, r, y],
      [r, y + 11, w, y + 11, w, y],
      [w, h * 0.13, w * 0.86, 0, x, 0],
      [w * 0.14, 0, 0, h * 0.13, 0, y],
    ], tone.face);
    return shapes;
  },

  // The cat's body is left of the middle of its drawing, because of the tail.
  spots: ({ w }) => [{ use: 'in', x: w / 2 + 15, y: 16, sleep: true }],

  describe: ({ picks }) => `${picks.colour} bed${picks.back === 'ears' ? ' with ears' : ''}`,
};
