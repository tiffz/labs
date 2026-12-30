import { mix } from './color';
import type { Kit } from './kit';
import { HEART } from './marks';
import { FOOD, GLAZE, LABEL } from './palette';
import { oval, place, rect, toPoints, type Outline, type Shape } from './shapes';

const { rose, terracotta, honey, sky, dusk } = GLAZE;

/** The part of an outline below a height, for food in a window. */
function below(outline: Outline, level: number): Outline {
  const points = toPoints(outline);
  return points.flatMap(([x, y], i) => {
    const [nx, ny] = points[(i + 1) % points.length];
    const kept = y <= level ? [[x, y]] : [];
    const crosses = y <= level !== ny <= level;
    return crosses ? [...kept, [x + ((nx - x) * (level - y)) / (ny - y), level]] : kept;
  });
}

/** A tall tub of treats with a window in it, and a tray where they come out. */
export const DISPENSERS: Kit = {
  name: 'treat dispenser',
  scale: 0.71,
  options: {
    size: { tall: 45, squat: 30, small: 25 },
    colour: { rose: 28, terracotta: 28, honey: 22, sky: 14, dusk: 8 },
    lid: { flat: 44, dome: 40, 'cat ears': 16 },
    window: { tall: 42, round: 42, heart: 16 },
    level: { full: 34, half: 44, low: 22 },
  },
  sizes: {
    tall: { w: [62, 72], h: [92, 110] },
    squat: { w: [80, 94], h: [74, 86] },
    small: { w: [52, 60], h: [62, 72] },
  },
  tones: { rose, terracotta, honey, sky, dusk },
  clashes: [
    { why: 'A heart this small is a speck.', when: (p) => p.size === 'small' && p.window === 'heart' },
    { why: 'A rare colour deserves more than a plain window.', when: (p) => ['sky', 'dusk'].includes(p.colour ?? '') && p.lid === 'flat' && p.window === 'tall' },
    { why: 'Ears far apart look like a torn box.', when: (p) => p.size === 'squat' && p.lid === 'cat ears' },
  ],

  draw({ picks, w, h }, tone = GLAZE[picks.colour as keyof typeof GLAZE]) {
    const shapes: Shape[] = [];
    const add = (part: Shape['part'], outline: Outline, fill: Shape['fill']) => shapes.push({ part, outline, fill });
    const trim = mix(tone.face[1], tone.band, 0.45);
    if (picks.lid === 'cat ears') {
      const ear = w * 0.34;
      for (const mirror of [false, true]) {
        const outline = [[0, h - 4], [w * 0.1, h + ear * 0.75], [w * 0.05 + ear, h - 4]];
        add('flap', mirror ? place(outline, w, 0, 1, true) : outline, tone.face[0]);
      }
    }
    if (picks.lid === 'dome') add('flap', [[0, h - 6], [0, h], [w * 0.02, h + w * 0.24, w * 0.98, h + w * 0.24, w, h], [w, h - 6]], trim);
    // Square at the top, or the lid leaves a notch in each corner.
    add('face', [[0, 0], [w, 0], [w, h], [0, h]], tone.face);
    if (picks.lid === 'flat') add('rim', rect(-3, h - 9, w + 6, 12, 4), trim);

    const tray = Math.max(11, h * 0.15);
    const [low, high] = [tray + 15, h - (picks.lid === 'flat' ? 16 : 9)];
    const [middle, room] = [(low + high) / 2, high - low];
    const across = Math.min(w * 0.6, room);
    const glass =
      picks.window === 'round'
        ? oval(w / 2, middle, across / 2, across / 2)
        : picks.window === 'heart'
          ? place(HEART[0], w / 2, middle - across * 0.01, across / 25)
          : rect(w * 0.31, low, w * 0.38, room, 7);
    add('mark', glass, LABEL);
    const box = toPoints(glass).map(([, y]) => y);
    const [bottom, top] = [Math.min(...box), Math.max(...box)];
    add('food', below(glass, bottom + (top - bottom) * { full: 0.58, half: 0.42, low: 0.26 }[picks.level]!), FOOD);

    add('contents', oval(w / 2, tray, w * 0.4, 7), FOOD);
    add('rim', [[-6, tray], [w + 6, tray], [w + 1, 0], [-1, 0]], trim);
    return shapes;
  },

  spots: ({ w }) => [
    { use: 'by', x: -112, y: 0 },
    { use: 'by', x: w + 112, y: 0 },
  ],

  describe({ picks }) {
    const lid = { flat: '', dome: ' with a round lid', 'cat ears': ' with cat ears' }[picks.lid];
    const pane = { tall: '', round: ', round window', heart: ', heart window' }[picks.window];
    const level = { full: ', full', half: ', half full', low: ', nearly empty' }[picks.level];
    return `${picks.size} ${picks.colour} treat dispenser${lid}${pane}${level}`;
  },
};
