import type { Kit } from './kit';
import { EARS } from './marks';
import { CARD, INSIDE, PINK_PAD, ROPE, TOY } from './palette';
import { oval, place, rect, type Outline, type Shape } from './shapes';

const { kraft: beige, peach, honey, rose } = CARD;
const TONES = { beige, peach, honey, rose };
/** What the shelves are covered in. Never the colour of the house they sit on. */
const SHELF = { beige: PINK_PAD, peach: beige.face, honey: PINK_PAD, rose: beige.face };
const PAD = 11;
const POST = 13;

/** A soft shelf with raised ends. A dip in the top edge says nest, because nothing up here shows a top. */
const nest = (x: number, y: number, w: number): Outline => [
  [x + 5, y],
  [x + w - 5, y],
  [x + w + 1, y, x + w + 1, y + 16, x + w - 5, y + 17],
  [x + w - 14, y + 18, x + w - 16, y + 11, x + w - 24, y + 11],
  [x + 24, y + 11],
  [x + 16, y + 11, x + 14, y + 18, x + 5, y + 17],
  [x - 1, y + 16, x - 1, y, x + 5, y],
];

/** Every level is edge-on, seen from the front. The first one drawn mixed two views and looked twisted. */
export const TREES: Kit = {
  name: 'cat tree',
  scale: 0.71,
  options: {
    size: { tower: 38, steps: 38, twin: 24 },
    colour: { beige: 46, peach: 18, honey: 18, rose: 18 },
    top: { nest: 60, flat: 40 },
    door: { round: 55, arch: 28, cat: 17 },
    toy: { none: 45, ball: 55 },
  },
  sizes: {
    tower: { w: [98, 116], h: [134, 158] },
    steps: { w: [138, 160], h: [118, 142] },
    twin: { w: [122, 144], h: [120, 144] },
  },
  tones: TONES,
  clashes: [],

  draw({ picks, w, h }, tone = TONES[picks.colour as keyof typeof TONES]) {
    const shapes: Shape[] = [];
    const add = (part: Shape['part'], outline: Outline, fill: Shape['fill']) => shapes.push({ part, outline, fill });
    const pad = SHELF[picks.colour as keyof typeof SHELF];
    const steps = picks.size === 'steps';
    const twin = picks.size === 'twin';
    const crown = picks.top === 'nest' ? 18 : PAD;
    const seat = h - crown;
    const house = { w: Math.min(74, w * (twin ? 0.5 : 0.62)), h: Math.min(54, h * 0.4) };
    const houseX = steps ? 6 : (w - house.w) / 2;
    const roof = PAD + house.h;
    const wide = steps ? w * 0.56 : twin ? w * 0.94 : w * 0.86;
    const left = steps ? w - wide : (w - wide) / 2;

    // Posts first, so that every shelf covers their ends.
    if (steps) {
      const x = w - wide / 2 + 6;
      add('post', rect(x - POST / 2, 5, POST, seat, 0), ROPE);
    } else if (twin) for (const x of [w * 0.14, w * 0.86]) add('post', rect(x - POST / 2, 5, POST, seat, 0), ROPE);
    else add('post', rect((w - POST) / 2, roof, POST, seat - roof + 5, 0), ROPE);

    if (picks.toy === 'ball') {
      const x = steps ? left + 9 : twin ? w * 0.5 : left + 9;
      const drop = Math.min(26, (seat - roof) * 0.42);
      add('string', rect(x - 1, seat - drop, 2, drop + 4, 0), '#a0836c');
      add('toy', oval(x, seat - drop - 4, 5.5, 5.5), TOY);
    }
    add('face', rect(houseX, PAD - 2, house.w, house.h + 2, 3), tone.face);
    const [cx, r] = [houseX + house.w / 2, Math.min(house.w * 0.29, house.h * 0.34)];
    if (picks.door === 'round') add('inside', oval(cx, PAD + house.h * 0.48, r, r), INSIDE);
    if (picks.door === 'arch') {
      const y = PAD + 5;
      add('inside', [[cx - r, y], [cx + r, y], [cx + r, y + r * 0.9], [cx + r, y + r * 2.4, cx - r, y + r * 2.4, cx - r, y + r * 0.9]], INSIDE);
    }
    if (picks.door === 'cat') for (const outline of EARS) add('inside', place(outline, cx, PAD + house.h * 0.46, r / 13), INSIDE);

    add('pad', rect(steps ? 0 : houseX - 7, roof - 3, house.w + (steps ? 12 : 14), PAD, 5), pad);
    add('pad', rect(0, 0, w, PAD, 4), pad);
    add('pad', picks.top === 'nest' ? nest(left, seat, wide) : rect(left, seat, wide, PAD, 5), pad);
    return shapes;
  },

  spots({ picks, w, h }) {
    const x = picks.size === 'steps' ? w * 0.72 : w / 2;
    return [{ use: 'on', x, y: h - (picks.top === 'nest' ? 9 : 2), sleep: picks.top === 'nest' }];
  },

  describe({ picks }) {
    const shape = { tower: '', steps: 'stepped ', twin: 'two-post ' }[picks.size];
    const door = { round: 'a round door', arch: 'an arched door', cat: 'a cat-shaped door' }[picks.door];
    return `${shape}${picks.colour} cat tree with ${door}${picks.top === 'nest' ? ', a nest on top' : ''}${picks.toy === 'ball' ? ', and a ball' : ''}`;
  },
};
