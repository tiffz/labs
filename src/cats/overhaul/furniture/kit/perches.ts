import type { Kit, Traits } from './kit';
import { CARD, GLAZE, WOOD } from './palette';
import { oval, type Outline, type Shape } from './shapes';

const TONES = { rose: CARD.rose, peach: CARD.peach, sky: GLAZE.sky };

const PEG = 6;

/** A hammock hung from two pegs on the window sill. On one rope it was a coat hanger. */
export const PERCHES: Kit = {
  name: 'window perch',
  // Twice the others, because the wall is far away and all there is drawn small.
  scale: 1.42,
  hangs: true,
  options: {
    size: { wide: 100 },
    colour: { rose: 40, peach: 38, sky: 22 },
  },
  sizes: { wide: { w: [148, 166], h: [50, 58] } },
  tones: TONES,
  clashes: [],

  draw({ picks, w, h }, tone = TONES[picks.colour as keyof typeof TONES]) {
    const shapes: Shape[] = [];
    const add = (part: Shape['part'], outline: Outline, fill: Shape['fill']) => shapes.push({ part, outline, fill });
    const top = h - PEG;
    const [l, r] = [PEG, w - PEG];
    // One cloth, gathered at the pegs, and wide at the bottom so that you see it on both sides of the cat.
    add('face', [
      [l - 3, top - 3],
      [l + 4, top + 3],
      [w * 0.2, h * 0.46, w * 0.8, h * 0.46, r - 4, top + 3],
      [r + 3, top - 3],
      [w * 0.94, h * 0.06, w * 0.76, 0, w / 2, 0],
      [w * 0.24, 0, w * 0.06, h * 0.06, l - 3, top - 3],
    ], tone.face);
    for (const x of [l, r]) add('post', oval(x, top, PEG, PEG), WOOD);
    return shapes;
  },

  spots: ({ w, h }) => [{ use: 'on', x: w / 2, y: h * 0.52, sleep: true }],

  describe: ({ picks }) => `${picks.colour} window hammock`,
};

/** From the bottom of the cloth to the middle of its pegs. */
export const pegsAt = ({ h }: Traits) => (h - PEG) * PERCHES.scale;
