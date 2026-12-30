import { TILT } from './boxes';
import { mix } from './color';
import type { Kit } from './kit';
import { FISH, HEART, PAW } from './marks';
import { FOOD, GLAZE, TAIL, TAIL_ON_BLUE } from './palette';
import { boxOf, oval, place, type Outline, type Shape } from './shapes';

const SIDE_STEPS = 10;
const BAND_STEPS = 18;
const MARKS: Record<string, Outline[]> = { fish: FISH, heart: HEART, paw: PAW };

export const BOWLS: Kit = {
  name: 'bowl',
  scale: 0.562,
  options: {
    size: { low: 50, big: 28, small: 22 },
    colour: { rose: 25, terracotta: 27, honey: 21, sky: 10, 'hot pink': 6, dusk: 4 },
    pattern: { none: 14, band: 24, fish: 18, heart: 15, paw: 13 },
    food: { empty: 30, some: 38, heaped: 27, fish: 5 },
  },
  sizes: {
    low: { w: [82, 96], h: [42, 47] },
    big: { w: [114, 130], h: [48, 56] },
    small: { w: [57, 63], h: [32, 34] },
  },
  tones: GLAZE,
  clashes: [
    { why: 'A small bowl has no room for a picture.', when: (p) => p.size === 'small' && p.pattern !== undefined && !['none', 'band'].includes(p.pattern) },
    { why: 'A rare colour deserves a pattern.', when: (p) => ['sky', 'hot pink', 'dusk'].includes(p.colour ?? '') && p.pattern === 'none' },
    { why: 'A fish does not fit in a small bowl.', when: (p) => p.size === 'small' && p.food === 'fish' },
  ],

  draw({ picks, w, h }, tone = GLAZE[picks.colour as keyof typeof GLAZE]) {
    const shapes: Shape[] = [];
    const add = (part: Shape['part'], outline: Outline, fill: Shape['fill']) => shapes.push({ part, outline, fill });
    const tilt = (w * TILT) / 2;
    const rim = h - tilt;
    const base = w * 0.3;
    /** Half the bowl's width at a height: wide and plump, on a smaller flat foot. */
    const half = (y: number) => base + (w / 2 - base) * Math.sin((Math.PI / 2) * Math.min(1, y / rim)) ** 0.55;
    const right = Array.from({ length: SIDE_STEPS + 1 }, (_, i) => {
      const y = rim * (i / SIDE_STEPS) ** 1.6;
      return [w / 2 + half(y), y];
    });
    add('face', [...right, ...[...right].reverse().map(([x, y]) => [w - x, y])], tone.face);

    if (picks.pattern === 'band') {
      const edge = (y: number) =>
        Array.from({ length: BAND_STEPS + 1 }, (_, i) => {
          // Even steps round the bowl, so the band curves like the rim and has no kinks.
          const turn = (Math.PI * i) / BAND_STEPS;
          return [w / 2 - Math.cos(turn) * half(y), y - tilt * 0.6 * Math.sin(turn)];
        });
      const thick = Math.max(10, h * 0.2);
      const top = rim * 0.78;
      add('mark', [...edge(top), ...edge(top - thick).reverse()], tone.band);
    }
    const picture = MARKS[picks.pattern] ?? [];
    if (picture.length > 0) {
      // Fill the plain part of the front, between the foot and the rim's lowest point.
      const { bottom, top } = boxOf(picture);
      const room = rim - tilt - 7;
      const k = Math.min(0.95, room / (top - bottom));
      for (const outline of picture)
        add('mark', place(outline, w / 2, 3.5 + room / 2 - ((top + bottom) / 2) * k, k), tone.ink);
    }

    add('opening', oval(w / 2, rim, w / 2, tilt), mix(tone.face[0], '#fff4e4', 0.45));
    if (picks.food === 'empty') add('inside', oval(w / 2, rim - tilt * 0.08, w * 0.41, tilt * 0.72), tone.face[1]);
    else {
      // The same oval as the empty bowl's inside, with a round top when it is heaped.
      const [across, dip] = [w * 0.41, tilt * 0.72];
      const rise = picks.food === 'heaped' ? w * 0.15 : dip;
      const upper = oval(w / 2, rim, across, rise).slice(0, 3);
      const lower = oval(w / 2, rim, across, dip).slice(3);
      add('contents', [...upper, ...lower], FOOD);
      if (picks.food === 'fish') {
        const at = (dx: number, dy: number) => [w / 2 + dx * w, rim + dy * w];
        const colour = ['sky', 'dusk'].includes(picks.colour) ? TAIL_ON_BLUE : TAIL;
        add(
          'contents',
          [
            at(-0.05, 0.02),
            [...at(-0.045, 0.06), ...at(-0.03, 0.1), ...at(-0.035, 0.14)],
            at(-0.18, 0.28),
            [...at(-0.08, 0.26), ...at(-0.02, 0.24), ...at(0, 0.21)],
            [...at(0.02, 0.24), ...at(0.08, 0.26), ...at(0.18, 0.28)],
            at(0.035, 0.14),
            [...at(0.03, 0.1), ...at(0.045, 0.06), ...at(0.05, 0.02)],
            // A round end, where it goes into the food.
            [...at(0.03, -0.005), ...at(-0.03, -0.005), ...at(-0.05, 0.02)],
          ],
          colour
        );
      }
    }
    return shapes;
  },

  spots: ({ w }) => [{ use: 'by', x: w / 2, y: 0 }],

  describe({ picks }) {
    const pattern: Record<string, string> = { none: '', band: ' with a band', fish: ' with a fish', heart: ' with a heart', paw: ' with a paw print' };
    const food = { empty: ', empty', some: '', heaped: ', heaped', fish: ', with a whole fish in it' }[picks.food];
    return `${picks.size} ${picks.colour} bowl${pattern[picks.pattern]}${food}`;
  },
};
