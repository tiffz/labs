import type { Kit } from './kit';
import { PINK_PAD, ROPE, TOY } from './palette';
import { oval, rect, type Outline, type Shape } from './shapes';

const PAD = 14;
const POST = 16;
const TONES = { pink: { face: ROPE, ink: '#fff3e2', band: ROPE[1] } };

/** A slab that dips in the middle, in one curve, which says that a cat sleeps there. */
const nest = (x: number, y: number, w: number): Outline => [
  [x + 6, y],
  [x + w - 6, y],
  [x + w + 1, y, x + w + 1, y + 20, x + w - 6, y + 20],
  [x + w * 0.76, y + 20, x + w * 0.72, y + 11, x + w / 2, y + 11],
  [x + w * 0.28, y + 11, x + w * 0.24, y + 20, x + 6, y + 20],
  [x - 1, y + 20, x - 1, y, x + 6, y],
];

/**
 * Bare slabs on posts, like the scratching post's. No houses and no openings: levels stand side by
 * side, so that the cat has room above each. It has a place of its own in the room, so there is one.
 */
export const TREES: Kit = {
  name: 'cat tree',
  scale: 1,
  options: {
    size: { big: 100 },
    colour: { pink: 100 },
    shape: { steps: 40, low: 30, bridge: 30 },
    high: { left: 50, right: 50 },
    top: { nest: 65, flat: 35 },
  },
  sizes: {
    big: { w: [296, 320], h: [214, 240] },
  },
  tones: TONES,
  clashes: [],

  draw({ picks, w, h }) {
    const shapes: Shape[] = [];
    const add = (part: Shape['part'], outline: Outline, fill: Shape['fill']) => shapes.push({ part, outline, fill });
    const flip = (x: number, wide = 0) => (picks.high === 'left' ? x : w - x - wide);
    const seat = h - (picks.top === 'nest' ? 20 : PAD);
    const top = 142;
    const post = (x: number, up: number, part: 'face' | 'post' = 'post') => add(part, rect(flip(x, POST), 6, POST, up, 0), ROPE);

    const toy = flip(14);
    add('string', rect(toy - 1, seat - 34, 2, 38, 0), '#a0836c');
    add('toy', oval(toy, seat - 38, 7, 7), TOY);
    post((top - POST) / 2, seat, 'face');
    const second = { steps: 0.56, low: 0.34, bridge: 0.5 }[picks.shape]! * h;
    const [x, wide] = [top + 8, w - top - 8];
    if (picks.shape === 'bridge') for (const at of [x + 18, w - 18 - POST]) post(at, second - PAD);
    else post(x + (wide - POST) / 2, second - PAD);
    add('pad', rect(flip(x, wide), second - PAD, wide, PAD, 5), PINK_PAD);
    add('pad', rect(0, 0, w, PAD, 5), PINK_PAD);
    add('pad', picks.top === 'nest' ? nest(flip(0, top), seat, top) : rect(flip(0, top), seat, top, PAD, 5), PINK_PAD);
    return shapes;
  },

  spots({ picks, w, h }) {
    const x = picks.high === 'left' ? 71 : w - 71;
    return [{ use: 'on', x, y: h - (picks.top === 'nest' ? 9 : 2), sleep: picks.top === 'nest' }];
  },

  describe({ picks }) {
    const shape = { steps: ' and a step', low: ' and a low step', bridge: ' and a wide step' }[picks.shape];
    return `cat tree with ${picks.top === 'nest' ? 'a nest' : 'a flat top'} on the ${picks.high}${shape}`;
  },
};
