import type { Kit } from './kit';
import { CARD, GLAZE, WOOD } from './palette';
import { oval, type Outline, type Shape } from './shapes';

const TONES = { rose: CARD.rose, peach: CARD.peach, sky: GLAZE.sky };

/** A seat hung from pegs under the window. On brackets it looked like a coffee table on the wall. */
export const PERCHES: Kit = {
  name: 'window perch',
  // Twice the others, because the wall is far away and all there is drawn small.
  scale: 1.42,
  hangs: true,
  options: {
    size: { wide: 55, narrow: 45 },
    colour: { rose: 40, peach: 38, sky: 22 },
    seat: { nest: 55, hammock: 45 },
  },
  sizes: {
    wide: { w: [136, 154], h: [54, 60] },
    narrow: { w: [112, 126], h: [48, 54] },
  },
  tones: TONES,
  clashes: [],

  draw({ picks, w, h }, tone = TONES[picks.colour as keyof typeof TONES]) {
    const shapes: Shape[] = [];
    const add = (part: Shape['part'], outline: Outline, fill: Shape['fill']) => shapes.push({ part, outline, fill });
    const peg = 6;
    const top = h - peg;
    const [l, r] = [peg, w - peg];
    if (picks.seat === 'hammock') {
      // One cloth, gathered at the pegs.
      add('face', [
        [l - 3, top - 3],
        [l + 4, top + 3],
        [w * 0.22, h * 0.42, w * 0.78, h * 0.42, r - 4, top + 3],
        [r + 3, top - 3],
        [w * 0.86, -h * 0.02, w * 0.68, 0, w / 2, 0],
        [w * 0.32, 0, w * 0.14, -h * 0.02, l - 3, top - 3],
      ], tone.face);
    } else {
      const seat = 23;
      // One rope over one peg, like a picture's. Two upright ropes looked like a bed frame.
      add('string', [[7, 14], [w / 2, top], [w - 7, 14], [w - 11, 14], [w / 2, top - peg - 0.6], [11, 14]], '#a0836c');
      add('face', [
        [10, 0],
        [w - 10, 0],
        [w, 0, w + 1, seat, w - 8, seat],
        [w * 0.8, seat, w * 0.72, seat - 8, w / 2, seat - 8],
        [w * 0.28, seat - 8, w * 0.2, seat, 8, seat],
        [-1, seat, 0, 0, 10, 0],
      ], tone.face);
    }
    for (const x of picks.seat === 'nest' ? [w / 2] : [l, r]) add('post', oval(x, top, peg, peg), WOOD);
    return shapes;
  },

  spots: ({ picks, w, h }) => [{ use: 'on', x: w / 2, y: picks.seat === 'hammock' ? h * 0.5 : 14, sleep: true }],

  describe: ({ picks }) => `${picks.size} ${picks.colour} window ${picks.seat === 'nest' ? 'perch' : 'hammock'}`,
};
