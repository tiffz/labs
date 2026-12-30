import { TILT } from './boxes';
import { mix } from './color';
import type { Kit } from './kit';
import { FOOD, GLAZE } from './palette';
import { oval, type Outline, type Shape } from './shapes';

const { rose, terracotta, honey, sky, dusk } = GLAZE;

/** The quarter-circle number for curves. */
const ROUND = 0.5523;

/** A wide dish with things standing in it, so the cat has to eat round them. */
export const FEEDERS: Kit = {
  name: 'slow feeder',
  scale: 0.71,
  options: {
    size: { dish: 60, wide: 40 },
    colour: { honey: 28, terracotta: 26, rose: 24, sky: 14, dusk: 8 },
    maze: { bumps: 60, island: 40 },
  },
  sizes: {
    dish: { w: [98, 118], h: [32, 37] },
    wide: { w: [128, 150], h: [35, 42] },
  },
  tones: { rose, terracotta, honey, sky, dusk },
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

    // Round domes with a round foot, standing in the food. The first ones sat on the back rim like teeth.
    const dome = (x: number, y: number, half: number, tall: number) =>
      add('bump', [
        [x - half, y],
        [x - half, y + tall * ROUND, x - half * ROUND, y + tall, x, y + tall],
        [x + half * ROUND, y + tall, x + half, y + tall * ROUND, x + half, y],
        [x + half, y - half * 0.27, x - half, y - half * 0.27, x - half, y],
      ], tone.face[0]);
    const y = rim - tilt * 0.3;
    if (picks.maze === 'island') dome(w / 2, y - tilt * 0.08, w * 0.17, tilt * 1.15);
    else {
      const count = picks.size === 'wide' ? 3 : 2;
      for (let i = 0; i < count; i++) dome(w * (i + 1) / (count + 1), y, w * 0.078, tilt * 0.95);
    }
    return shapes;
  },

  spots: ({ w }) => [
    { use: 'by', x: w / 2, y: 0 },
    { use: 'by', x: -100, y: 0 },
    { use: 'by', x: w + 100, y: 0 },
  ],

  describe({ picks }) {
    const maze = { bumps: 'bumps', island: 'one big bump' }[picks.maze];
    return `${picks.size === 'wide' ? 'wide ' : ''}${picks.colour} slow feeder with ${maze} in it`;
  },
};
