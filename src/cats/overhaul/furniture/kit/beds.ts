import { mix } from './color';
import type { Kit } from './kit';
import { CUSHION, GLAZE } from './palette';
import { oval, type Outline, type Shape } from './shapes';

const { rose, terracotta, honey, sky } = GLAZE;

/** A smaller sister of the round bed in `art/CatBed.tsx`, for everyone who buys a second. */
export const BEDS: Kit = {
  name: 'bed',
  scale: 0.71,
  options: {
    size: { round: 60, small: 40 },
    colour: { terracotta: 34, honey: 30, rose: 22, sky: 14 },
  },
  sizes: {
    round: { w: [142, 160], h: [66, 74] },
    small: { w: [112, 128], h: [54, 60] },
  },
  tones: { rose, terracotta, honey, sky },
  clashes: [],

  draw({ picks, w, h }, tone = GLAZE[picks.colour as keyof typeof GLAZE]) {
    const shapes: Shape[] = [];
    const add = (part: Shape['part'], outline: Outline, fill: Shape['fill']) => shapes.push({ part, outline, fill });
    const rx = w / 2;
    const y = h * 0.58;
    const back = h - y;
    // One fat ring, seen from a little above, as the first bed is.
    add('pad', oval(rx, y, rx, back), tone.face);
    // Without the darker wall inside, the cushion looks like floor and the bed like a swim ring.
    add('inside', oval(rx, y, rx * 0.76, back * 0.68), mix(tone.face[1], tone.band, 0.42));
    add('inside', oval(rx, y - back * 0.16, rx * 0.72, back * 0.6), CUSHION);
    const dip = y - back * 0.42;
    add('face', [
      [0, y],
      [w * 0.03, y - back * 0.06, w * 0.1, y - back * 0.06, w * 0.14, y - back * 0.05],
      [w * 0.2, dip, w * 0.34, dip, rx, dip],
      [w * 0.66, dip, w * 0.8, dip, w * 0.86, y - back * 0.05],
      [w * 0.9, y - back * 0.06, w * 0.97, y - back * 0.06, w, y],
      [w, h * 0.2, w * 0.79, 0, rx, 0],
      [w * 0.21, 0, 0, h * 0.2, 0, y],
    ], tone.face);
    return shapes;
  },

  spots: ({ w }) => [{ use: 'in', x: w / 2, y: 14, sleep: true }],

  describe: ({ picks }) => `${picks.size === 'small' ? 'small ' : ''}${picks.colour} bed`,
};
