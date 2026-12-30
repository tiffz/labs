import { mix } from './color';
import type { Kit } from './kit';
import { CUSHION, GLAZE } from './palette';
import { oval, type Outline, type Shape } from './shapes';

const { rose, terracotta, honey, sky } = GLAZE;
/** The quarter-circle number for curves. */
const ROUND = 0.5523;

/** A smaller sister of the round bed in `art/CatBed.tsx`, for everyone who buys a second. */
export const BEDS: Kit = {
  name: 'bed',
  scale: 0.71,
  options: {
    size: { round: 60, small: 40 },
    colour: { terracotta: 34, honey: 30, rose: 22, sky: 14 },
    back: { plain: 88, ears: 12 },
  },
  sizes: {
    round: { w: [140, 160], h: [53, 59] },
    small: { w: [112, 128], h: [43, 47] },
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
    if (picks.back === 'ears')
      for (const side of [-1, 1]) add('flap', [[x + side * w * 0.03, h - 4], [x + side * w * 0.115, h + w * 0.1], [x + side * w * 0.22, h - 6]], back);
    add('pad', oval(x, y, x, h - y), back);
    add('opening', oval(x, y, across, deep), mix(tone.face[1], tone.band, 0.42));
    // A plump cushion, tinted. A thin cream one looked like teeth, and a pale one like the floor.
    add('inside', oval(x, y - deep * 0.12, across * 0.96, deep * 0.9), mix(tone.face[0], CUSHION, 0.45));
    // The front lip follows the hole all the way round. A straighter one looked like a mouth.
    const [l, r] = [x - across, x + across];
    add('face', [
      [0, y],
      [l, y],
      [l, y - deep * ROUND, x - across * ROUND, y - deep, x, y - deep],
      [x + across * ROUND, y - deep, r, y - deep * ROUND, r, y],
      [w, y],
      [w, h * 0.13, w * 0.86, 0, x, 0],
      [w * 0.14, 0, 0, h * 0.13, 0, y],
    ], tone.face);
    return shapes;
  },

  spots: ({ w }) => [{ use: 'in', x: w / 2, y: 14, sleep: true }],

  describe: ({ picks }) => `${picks.size === 'small' ? 'small ' : ''}${picks.colour} bed${picks.back === 'ears' ? ' with ears' : ''}`,
};
