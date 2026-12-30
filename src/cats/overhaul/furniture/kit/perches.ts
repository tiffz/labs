import type { Kit } from './kit';
import { CARD, GLAZE, WOOD } from './palette';
import { place, rect, type Outline, type Shape } from './shapes';

const TONES = { rose: CARD.rose, peach: CARD.peach, sky: GLAZE.sky };

/** A padded shelf under the window. The cat in it is the picture, so it is only a cushion and a board. */
export const PERCHES: Kit = {
  name: 'window perch',
  // Twice the others, because the wall is far away and all there is drawn small.
  scale: 1.42,
  /** Hangs from the sill instead of standing on the floor. */
  hangs: true,
  options: {
    size: { wide: 55, narrow: 45 },
    colour: { rose: 42, peach: 40, sky: 18 },
    seat: { cushion: 45, nest: 30, hammock: 25 },
  },
  sizes: {
    wide: { w: [138, 156], h: [40, 45] },
    narrow: { w: [112, 126], h: [38, 43] },
  },
  tones: TONES,
  clashes: [],

  draw({ picks, w, h }, tone = TONES[picks.colour as keyof typeof TONES]) {
    const shapes: Shape[] = [];
    const add = (part: Shape['part'], outline: Outline, fill: Shape['fill']) => shapes.push({ part, outline, fill });
    const soft = 25;
    const low = h - soft;
    if (picks.seat === 'hammock') {
      const arm: Outline = rect(4, 0, 10, h, 3);
      add('post', arm, WOOD);
      add('post', place(arm, w, 0, 1, true), WOOD);
      add('face', [[4, h - 4], [w * 0.2, h - 15, w * 0.8, h - 15, w - 4, h - 4], [w - 8, low - 8, w * 0.72, low - 10, w / 2, low - 10], [w * 0.28, low - 10, 8, low - 8, 4, h - 4]], tone.face);
    } else {
      for (const mirror of [false, true]) {
        const arm: Outline = [[w * 0.12, low], [w * 0.12, 0], [w * 0.12 + 7, 0], [w * 0.12 + 20, low]];
        add('post', mirror ? place(arm, w, 0, 1, true) : arm, WOOD);
      }
      add('face', picks.seat === 'nest'
        ? [[6, low], [w - 6, low], [w + 2, low, w + 2, h, w - 7, h], [w - 17, h, w - 17, h - 8, w - 28, h - 8], [28, h - 8], [17, h - 8, 17, h, 7, h], [-2, h, -2, low, 6, low]]
        : rect(3, low, w - 6, soft - 3, 8), tone.face);
    }
    if (picks.seat !== 'hammock') add('rim', rect(0, low - 6, w, 9, 3), WOOD);
    return shapes;
  },

  spots: ({ picks, w, h }) => [{ use: 'on', x: w / 2, y: h - { cushion: 6, nest: 10, hammock: 15 }[picks.seat]!, sleep: true }],

  describe({ picks }) {
    const seat = { cushion: 'a cushion', nest: 'a nest', hammock: 'a hammock' }[picks.seat];
    return `${picks.size} ${picks.colour} window perch with ${seat}`;
  },
};
