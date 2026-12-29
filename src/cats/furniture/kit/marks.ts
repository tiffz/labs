import { oval, place, type Outline } from './shapes';

/** Things printed on a face, drawn around 0,0. Big and plain, so they survive a phone. */
export const FISH: Outline[] = [
  [
    [-15, 0],
    [-9, 10, 4, 10, 9, 1.5],
    [16, 8],
    [16, -8],
    [9, -1.5],
    [4, -10, -9, -10, -15, 0],
  ],
];

export const HEART: Outline[] = [
  [
    [0, -11],
    [-16, 0, -11, 12, 0, 5],
    [11, 12, 16, 0, 0, -11],
  ],
];

export const PAW: Outline[] = [
  oval(0, -5, 8.5, 6.5),
  oval(-10, 3, 3.6, 4.2),
  oval(-3.8, 8, 3.6, 4.2),
  oval(3.8, 8, 3.6, 4.2),
  oval(10, 3, 3.6, 4.2),
];

const ARROW: Outline = [
  [0, 9],
  [7, 1],
  [3, 1],
  [3, -9],
  [-3, -9],
  [-3, 1],
  [-7, 1],
];
export const ARROWS: Outline[] = [place(ARROW, -8.5, 0), place(ARROW, 8.5, 0)];

/** Two eyes and a nose, drawn on. */
export const FACE: Outline[] = [
  oval(-11, 3, 4.6, 5.6),
  oval(11, 3, 4.6, 5.6),
  [
    [-4.5, -4],
    [4.5, -4],
    [0, -9],
  ],
];

/** A cat's head, cut out of the front. */
export const EARS: Outline[] = [
  [
    [-14, -9],
    [-15, 3],
    [-13, 12],
    [-6, 6.5],
    [6, 6.5],
    [13, 12],
    [15, 3],
    [14, -9],
  ],
];
