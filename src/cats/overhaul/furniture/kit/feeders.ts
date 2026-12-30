import { TILT } from './boxes';
import { mix } from './color';
import type { Kit } from './kit';
import { FOOD, GLAZE } from './palette';
import { oval, type Outline, type Shape } from './shapes';

const { rose, terracotta, honey, sky } = GLAZE;

/** The quarter-circle number for curves. */
const ROUND = 0.5523;

/** A wide dish with things standing in it, so the cat has to eat round them. */
export const FEEDERS: Kit = {
  name: 'slow feeder',
  scale: 0.71,
  options: {
    size: { dish: 60, wide: 40 },
    colour: { honey: 28, terracotta: 26, rose: 24, sky: 14 },
    maze: { three: 60, one: 40 },
  },
  sizes: {
    dish: { w: [98, 118], h: [32, 37] },
    wide: { w: [128, 150], h: [35, 42] },
  },
  tones: { rose, terracotta, honey, sky },
  clashes: [],

  draw({ picks, w, h }, tone = GLAZE[picks.colour as keyof typeof GLAZE]) {
    const shapes: Shape[] = [];
    const add = (part: Shape['part'], outline: Outline, fill: Shape['fill']) => shapes.push({ part, outline, fill });
    const tilt = (w * TILT) / 2;
    const rim = h - tilt;
    // Straight, sloping sides on a wide foot. The bowls are the round ones.
    const foot = w * 0.09;
    add('face', [[0, rim], [w * 0.01, rim * 0.5, foot * 0.6, 0, foot + 5, 0], [w - foot - 5, 0], [w - foot * 0.6, 0, w * 0.99, rim * 0.5, w, rim]], tone.face);
    add('opening', oval(w / 2, rim, w / 2, tilt), mix(tone.face[0], '#fff4e4', 0.45));
    add('contents', oval(w / 2, rim - tilt * 0.05, w * 0.43, tilt * 0.76), FOOD);

    // Round domes, all inside the food: on the rim they looked like teeth. One or three, because two are eyes.
    const dome = (x: number, y: number, half: number, tall: number) =>
      add('bump', [
        [x - half, y],
        [x - half, y + tall * ROUND, x - half * ROUND, y + tall, x, y + tall],
        [x + half * ROUND, y + tall, x + half, y + tall * ROUND, x + half, y],
        [x + half, y - half * 0.27, x - half, y - half * 0.27, x - half, y],
      ], tone.face[0]);
    const y = rim - tilt * 0.22;
    if (picks.maze === 'one') dome(w / 2, y, w * 0.16, tilt * 0.84);
    else for (const side of [-1, 0, 1]) dome(w * (0.5 + side * 0.22), y, w * 0.078, tilt * 0.74);
    return shapes;
  },

  spots: ({ w }) => [
    { use: 'by', x: w / 2, y: 0 },
    { use: 'by', x: -100, y: 0 },
    { use: 'by', x: w + 100, y: 0 },
  ],

  describe({ picks }) {
    const maze = { three: 'bumps', one: 'one big bump' }[picks.maze];
    return `${picks.size === 'wide' ? 'wide ' : ''}${picks.colour} slow feeder with ${maze} in it`;
  },
};
