import { TILT } from './boxes';
import { mix } from './color';
import type { Kit } from './kit';
import { HEART } from './marks';
import { FOOD, GLAZE } from './palette';
import { oval, place, rect, type Outline, type Shape } from './shapes';

const { rose, terracotta, honey, sky, dusk } = GLAZE;

/** A wide dish with things standing in it, so the cat has to eat round them. */
export const FEEDERS: Kit = {
  name: 'slow feeder',
  scale: 0.71,
  options: {
    size: { dish: 60, wide: 40 },
    colour: { honey: 28, terracotta: 26, rose: 24, sky: 14, dusk: 8 },
    maze: { bumps: 48, hills: 34, heart: 18 },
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

    const base = rim - tilt * 0.35;
    const tall = Math.max(16, h * 0.55);
    if (picks.maze === 'bumps') {
      const count = Math.round(w / 36);
      const wide = w * 0.11;
      for (let i = 0; i < count; i++) {
        const x = w * (0.2 + (0.6 * i) / (count - 1));
        add('bump', rect(x - wide / 2, base, wide, i % 2 ? tall : tall * 0.8, wide / 2), tone.face[0]);
      }
    }
    if (picks.maze === 'hills') {
      const [l, r] = [w * 0.15, w * 0.85];
      const third = (r - l) / 3;
      add('bump', [[l, base], ...[0, 1, 2].flatMap((i) => {
        const x = l + third * i;
        const top = base + tall * (i === 1 ? 1.35 : 0.95);
        return [[x + third * 0.08, top, x + third * 0.92, top, x + third, base + tall * (i === 2 ? 0 : 0.22)]];
      })], tone.face[0]);
    }
    if (picks.maze === 'heart') {
      const k = (tall * 1.45) / 21;
      for (const outline of HEART) add('bump', place(outline, w / 2, base + 10 * k, k * 1.1), tone.face[0]);
    }
    return shapes;
  },

  spots: ({ w }) => [
    { use: 'by', x: w / 2, y: 0 },
    { use: 'by', x: -100, y: 0 },
    { use: 'by', x: w + 100, y: 0 },
  ],

  describe({ picks }) {
    const maze = { bumps: 'bumps', hills: 'hills', heart: 'a heart' }[picks.maze];
    return `${picks.size === 'wide' ? 'wide ' : ''}${picks.colour} slow feeder with ${maze} in it`;
  },
};
