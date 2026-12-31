import { distance, ends, hue, lab, middle, strength } from './color';
import type { Kit, Traits } from './kit';
import { CUSHION, FLOOR, FOOD, LEAF } from './palette';
import { boxOf, contains, toPoints, type Box, type Shape } from './shapes';

/**
 * The style rules, as measurements. Each names the part of `DESIGN.md` it keeps. If a drawing breaks
 * one, change the drawing or the kit; the numbers move only when the owner changes the look.
 */
export const RULES = {
  'on the floor': { min: -0.01, max: 0.01, why: 'It must stand on the floor, and nothing may hang below.' },
  'one fifth tilt': { min: 0.18, max: 0.22, why: 'Every visible top is one fifth as tall as it is wide.' },
  'smaller than the cat': { max: 115, why: 'Nothing you buy may be over 55% of the cat\'s width.' },
  'as wide as the first bed': { min: 160, max: 178, why: 'In a narrow one the cat hides the bed. The first is 169 wide.' },
  'a cat tree\'s place': { max: 320, why: 'The space kept for it in every room is this wide.' },
  'a cat tree\'s top': { max: 240, why: 'Any higher, and the cat on it hides the window.' },
  'wide enough for a cat': { min: 110, max: 170, why: 'The cat should look a little too big for a slab, and no more.' },
  'headroom': { min: 162, why: 'The cat is 162 tall, so one level never stands above another.' },
  'not a sliver': { min: 14, why: 'Its front must be tall and wide enough to read as a thing.' },
  'few parts': { max: 9, why: 'The less a thing matters, the fewer parts it gets.' },
  'something on it': { min: 1, why: 'A blank rectangle does not say what it is.' },
  'one or two ideas': { max: 2, why: 'Tape, a print and a box inside are three jokes at once.' },
  'deeper than its opening': { min: 1.4, why: 'Otherwise it is more hole than box.' },
  'opening near the floor': { max: 1.3, why: 'We look straight ahead, so we cannot see into something tall.' },
  'ears close together': { max: 1.3, why: 'Far apart, they look like a torn box.' },
  'little darkness': { max: 2300, why: 'Only the cat is a big dark shape.' },
  'low and round': { min: 1.65, why: 'Tall bowls look like flowerpots.' },
  'low heap': { max: 0.17, why: 'A tall smooth heap of food does not look like food.' },
  'no slivers': { min: 0.8, why: 'What shows beyond a band is at least about as thick as the band.' },
  'big enough to see': { min: 5, why: 'Smaller details turn to dirt on a phone.' },
  'inside the front': { min: 0, max: 0, why: 'Printed marks and holes stay clear of the edge.' },
  'nothing collides': { min: 2, why: 'Marks, holes and tape keep a gap.' },
  'nothing floats': { min: 0, max: 0, why: 'Every post ends on something, and a bump is all inside the food.' },
  'a hole, not a mouth': { max: 0.04, why: 'A front that cuts straight across a round hole looks like a lip.' },
  'light trim': { max: 15, why: 'A lid or tray much darker than the front looks muddy.' },
  'clean trim': { min: 1, why: 'A darker lid or tray in a greyer colour looks dirty.' },
  'wide enough to lie in': { min: 0.6, why: 'A hammock narrower than this hides under the cat.' },
  'not the floor': { min: 12, why: 'A cushion in the floor\'s colour turns a bed into a hoop.' },
  'little brown': { max: 0.17, why: 'A window full of food is a brown slab.' },
  'stands out from the floor': { min: 22, why: 'It was 27, which made everything dark. The pale edge does the rest.' },
  'clear edges': { min: 12, why: 'Two parts that touch must look different.' },
  'print is readable': { min: 25, why: 'A mark you cannot make out is dirt.' },
  'food is not bowl': { min: 18, why: 'Brown on brown is a lump, and full must not look empty.' },
  'patterns go deeper': { min: 2, why: 'A paler pattern sinks into the floor, or splits the thing in two.' },
  'enough spots': { min: 6, why: 'Two or three stray spots look like dirt.' },
  'quiet pattern': { min: 6, max: 22, why: 'A pattern is the front\'s own colour, a little deeper.' },
  'faint fade': { min: 3, max: 16, why: 'One faint fade. Strong ones look striped.' },
  'the cat is darkest': { min: 40, why: 'Nothing else comes near the cat\'s black.' },
  'the plant\'s own green': { max: 1, why: 'Leaves match the plant on the bookcase.' },
  'no purple or green': { min: 0, max: 0, why: 'Warm pinks, oranges and browns, or a clean blue.' },
} as const satisfies Record<string, { min?: number; max?: number; why: string }>;

export type RuleName = keyof typeof RULES;

export interface Reading {
  rule: RuleName;
  value: number;
  /** What was measured. */
  what: string;
}

const limits = (rule: RuleName): { min?: number; max?: number } => RULES[rule];

export function broken({ rule, value }: Reading): boolean {
  const { min = -Infinity, max = Infinity } = limits(rule);
  return !(value >= min && value <= max);
}

/** How close to breaking, as a share of the limit. Null for rules that only pass or fail. */
export function slack({ rule, value }: Reading): number | null {
  const { min, max } = limits(rule);
  if (min === max || rule === 'on the floor') return null;
  return Math.min(
    min === undefined ? Infinity : (value - min) / min,
    max === undefined ? Infinity : (max - value) / max
  );
}

const width = (box: Box) => box.right - box.left;
const height = (box: Box) => box.top - box.bottom;
const gap = (a: Box, b: Box) =>
  Math.max(a.left - b.right, b.left - a.right, a.bottom - b.top, b.bottom - a.top);
const allowedHue = (hex: string) => {
  const h = hue(hex);
  return strength(hex) < 8 || h <= 95 || h >= 340 || (h >= 215 && h <= 285);
};
const nearest = (a: Shape, b: Shape) =>
  Math.min(...ends(a.fill).flatMap((p) => ends(b.fill).map((q) => distance(p, q))));

/** How far a mark must stay from the edge of the face. */
const MARGIN = 3;

const area = ({ outline }: Shape) => {
  const points = toPoints(outline);
  return Math.abs(
    points.reduce((sum, [x, y], i) => {
      const [nx, ny] = points[(i + 1) % points.length];
      return sum + (x * ny - nx * y) / 2;
    }, 0)
  );
};

/** The real distance between two outlines, or -1 where they overlap. */
function apart(a: Shape, b: Shape): number {
  const rough = gap(boxOf([a.outline]), boxOf([b.outline]));
  if (rough > 3) return rough;
  const [p, q] = [toPoints(a.outline), toPoints(b.outline)];
  if (p.some(([x, y]) => contains(q, x, y)) || q.some(([x, y]) => contains(p, x, y))) return -1;
  const near = (points: [number, number][], line: [number, number][]) => {
    let best = Infinity;
    for (const [x, y] of points)
      line.forEach(([ax, ay], i) => {
        const [bx, by] = line[(i + 1) % line.length];
        const long = (bx - ax) ** 2 + (by - ay) ** 2;
        const t = long === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / long));
        best = Math.min(best, Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)));
      });
    return best;
  };
  return Math.min(near(p, q), near(q, p));
}

/** The parts of a drawing, sorted out once for both kinds of rule. */
function sortParts(shapes: readonly Shape[]) {
  const boxes = shapes.map(({ outline }) => boxOf([outline]));
  const of = (...parts: Shape['part'][]) => shapes.flatMap((s, i) => (parts.includes(s.part) ? [i] : []));
  const faces = of('face');
  if (faces.length !== 1) throw new Error('a thing needs exactly one face');
  const [face] = faces;
  const front = boxes[face];
  /** A bowl's rim is on its front; a box's opening is above it. */
  const inRim = of('opening').some((i) => boxes[i].bottom < front.top - 1);
  /** Only a bed is drawn with its hole behind the front. */
  const isBed = inRim && of('opening')[0] < face;
  const fillsFront = (i: number) => width(boxes[i]) > width(front) * 0.6 && height(boxes[i]) > height(front) * 0.5;
  const holes = inRim ? [] : of('inside').filter((i) => !fillsFront(i));
  // A mark can be several shapes, such as a paw. Judge it whole.
  const printed = of('mark');
  const whole = [
    ...(printed.length > 0 ? [{ what: 'mark', own: printed }] : []),
    ...holes.map((i) => ({ what: 'hole', own: [i] })),
  ];
  return { boxes, of, face, front, inRim, isBed, whole };
}

export function measureShape(shapes: readonly Shape[], scale: number): Reading[] {
  const found: Reading[] = [];
  const add = (rule: RuleName, value: number, what: string) => found.push({ rule, value, what });
  const { boxes, of, face, front, inRim, isBed, whole: marks } = sortParts(shapes);
  const facePoints = toPoints(shapes[face].outline);
  const tapes = of('tape');

  add('on the floor', Math.min(...boxes.map((b) => b.bottom)), 'lowest point');
  add(isBed ? 'as wide as the first bed' : 'smaller than the cat', width(front) * scale, 'front width');
  const tall = Math.max(...boxes.map((b) => b.top)) * scale;
  const whole = width(boxOf(shapes.map(({ outline }) => outline))) * scale;
  const levels = of('pad').filter((i) => boxes[i].bottom > 1);
  if (levels.length > 0 && of('opening').length === 0) {
    add('a cat tree\'s place', whole, 'whole width');
    add('a cat tree\'s top', tall, 'height');
    for (const i of levels) add('wide enough for a cat', width(boxes[i]) * scale, 'slab');
    for (const i of levels)
      for (const j of levels)
        if (boxes[j].bottom > boxes[i].top && boxes[i].left < boxes[j].right && boxes[j].left < boxes[i].right)
          add('headroom', (boxes[j].bottom - boxes[i].top) * scale, 'level');
  } else {
    add('smaller than the cat', tall, 'height');
    if (of('pad').length > 0 && !isBed) add('smaller than the cat', whole, 'whole width');
  }
  add('not a sliver', Math.min(width(front), height(front)) * scale, 'front');
  const together = (part: Shape['part']) => Math.max(0, of(part).length - 1);
  add('few parts', shapes.length - together('mark') - together('pattern') - together('leaf') - together('bump'), 'parts');
  for (const i of of('pattern')) {
    add('big enough to see', Math.min(width(boxes[i]), height(boxes[i])) * scale, 'pattern');
    add('inside the front', toPoints(shapes[i].outline).filter(([x, y]) => x < front.left - 0.01 || x > front.right + 0.01 || y < front.bottom - 0.01 || y > front.top + 0.01).length, 'pattern');
  }
  const spots = of('pattern').filter((i) => shapes[i].outline.some((step) => step.length > 2));
  if (spots.length > 0) add('enough spots', spots.length, 'spots');
  for (const i of of('opening')) add('one fifth tilt', height(boxes[i]) / width(boxes[i]), 'opening');
  const held = of('contents');
  const above = of('opening').filter(() => !inRim);
  add('something on it', shapes.length - 1, 'extra parts');
  add('one or two ideas', [tapes.length, of('pattern').length, marks.length, inRim ? 0 : held.length].filter(Boolean).length, 'ideas');
  const ears = of('flap').filter((i) => shapes[i].outline.length === 3);
  // A bed has them at its two ends, where the cat does not hide them.
  if (ears.length === 2 && !isBed) {
    const tips = ears.map((i) => toPoints(shapes[i].outline).reduce((a, b) => (b[1] > a[1] ? b : a))[0]);
    add('ears close together', Math.abs(tips[0] - tips[1]) / height(front), 'ear tips');
  }
  for (const i of above) {
    add('deeper than its opening', height(front) / height(boxes[i]), 'front');
    add('opening near the floor', height(front) / width(front), 'front');
  }
  if (!inRim)
    // A cream cushion is not dark.
    add('little darkness', of('opening', 'inside').filter((i) => shapes[i].fill !== CUSHION).reduce((sum, i) => sum + area(shapes[i]), 0) * scale * scale, 'inside');
  else {
    const all = boxes[of('opening')[0]].top;
    add('low and round', width(front) / all, 'bowl');
    for (const i of held)
      if (shapes[i].fill === FOOD) add('low heap', (boxes[i].top - front.top) / width(front), 'food');
  }
  for (const i of [...tapes, ...of('mark')])
    if (width(boxes[i]) > width(front) * 0.8 && !inRim)
      add('no slivers', Math.min(front.top - boxes[i].top, boxes[i].bottom - front.bottom) / height(boxes[i]), 'band');
  for (const i of of('leaf', 'bump', 'post', 'pad', 'toy')) add('big enough to see', Math.min(width(boxes[i]), height(boxes[i])) * scale, shapes[i].part);
  const holds = (i: number, x: number, y: number) => contains(toPoints(shapes[i].outline), x, y);
  for (const i of of('post')) {
    const { left, right, bottom } = boxes[i];
    const isHeld = shapes.some(({ part }, j) => j !== i && part !== 'post' && holds(j, (left + right) / 2, bottom + 0.5));
    add('nothing floats', isHeld ? 0 : 1, 'post');
  }
  const food = of('contents').map((i) => toPoints(shapes[i].outline));
  for (const i of of('bump'))
    add('nothing floats', toPoints(shapes[i].outline).filter(([x, y]) => !food.some((points) => contains(points, x, y))).length, 'bump');
  // Posts and no slab: a cloth between pegs. The cat is 209 wide, and all on the wall is measured at half size.
  if (of('post').length > 0 && of('pad').length === 0) {
    const low = facePoints.filter(([, y]) => y < front.bottom + height(front) * 0.35).map(([x]) => x);
    add('wide enough to lie in', ((Math.max(...low) - Math.min(...low)) * scale) / (209 / 2), 'cloth under the cat');
  }
  if (inRim)
    for (const i of of('opening').filter((hole) => hole < face)) {
      const points = toPoints(shapes[i].outline);
      const { left, right, bottom, top } = boxes[i];
      const inside = points.map(([x, y]) => [(left + right) / 2 + (x - (left + right) / 2) * 0.94, (top + bottom) / 2 + (y - (top + bottom) / 2) * 0.94]);
      add('a hole, not a mouth', inside.filter(([x, y]) => contains(facePoints, x, y)).length / points.length, 'hole behind the front');
    }
  for (const i of of('food')) add('little brown', area(shapes[i]) / area(shapes[face]), 'window');
  for (const i of tapes) add('big enough to see', Math.min(width(boxes[i]), height(boxes[i])) * scale, 'tape');

  for (const { what, own } of marks) {
    const box = boxOf(own.map((i) => shapes[i].outline));
    // Stripes and bands run edge to edge on purpose. They can curve, so use their real thickness.
    const edgeToEdge = width(box) > width(front) * 0.8;
    const thick = edgeToEdge ? area(shapes[own[0]]) / width(box) : Math.min(width(box), height(box));
    add('big enough to see', thick * scale, what);
    const outside = own
      .flatMap((i) => toPoints(shapes[i].outline))
      .filter(([x, y]) =>
        edgeToEdge
          ? y < front.bottom + MARGIN || y > front.top - MARGIN
          : [[-MARGIN, 0], [MARGIN, 0], [0, -MARGIN], [0, MARGIN]].some(
              ([dx, dy]) => !contains(facePoints, x + dx, y + dy)
            )
      );
    add('inside the front', outside.length, what);
    for (const [other, list] of [['tape', tapes], ['opening', of('opening')], ['pattern', of('pattern')]] as const)
      for (const i of list)
        add('nothing collides', Math.min(...own.map((mine) => apart(shapes[mine], shapes[i]))), `${what} and ${other}`);
  }
  return found;
}

export function measureColour(shapes: readonly Shape[]): Reading[] {
  const found: Reading[] = [];
  const add = (rule: RuleName, value: number, what: string) => found.push({ rule, value, what });
  const { boxes, of, face, front, inRim, isBed, whole } = sortParts(shapes);
  const fill = shapes[face].fill;
  const colour = (i: number) => middle(shapes[i].fill);

  add('faint fade', distance(ends(fill)[0], ends(fill)[ends(fill).length - 1]), 'front');
  add('the cat is darkest', Math.min(...ends(fill).map((hex) => lab(hex)[0])), 'front');
  add('no purple or green', shapes.filter(({ part }) => part !== 'leaf').flatMap((s) => ends(s.fill)).filter((hex) => !allowedHue(hex)).length, 'colours');

  for (const i of of('leaf')) add('the plant\'s own green', Math.min(...LEAF.map((green) => distance(colour(i), green))), 'leaf');
  // Things that touch: shelves and what holds them, a rim and its pot, and a maze and its dinner.
  // A pad in the front's own top colour is one piece with it, as the back of a bed is.
  for (const i of of('rim', 'flap')) add('light trim', lab(colour(face))[0] - lab(colour(i))[0], shapes[i].part);
  for (const i of of('rim', 'flap'))
    if (lab(colour(i))[0] < lab(colour(face))[0] - 3) add('clean trim', strength(colour(i)) / strength(colour(face)), shapes[i].part);
  for (const i of of('pad', 'post')) if (shapes[i].fill !== fill && shapes[i].fill !== ends(fill)[0]) add('clear edges', distance(colour(i), colour(face)), `${shapes[i].part} and front`);
  for (const i of of('pad')) for (const j of of('post')) add('clear edges', distance(colour(i), colour(j)), 'pad and post');
  for (const i of of('bump')) for (const j of of('contents', 'inside')) add('food is not bowl', distance(colour(i), colour(j)), 'maze and dinner');

  // Tape on a box inside a box is not on the outline.
  // A bowl's rim is pale, and the pale edge keeps it off the floor.
  const outer = of('flap', ...(inRim ? [] : (['opening'] as const)), 'contents', 'leaf', 'rim', 'bump', 'post', 'pad', 'toy').filter(
    (i) => shapes[i].part !== 'contents' || shapes[i - 1]?.part !== 'contents'
  );
  for (const floor of FLOOR) {
    add('stands out from the floor', distance(colour(face), floor), 'front');
    // Tape and bands reach the edge. In the floor's colour they would cut the thing in two.
    for (const i of of('tape', 'mark'))
      if (shapes[i].part === 'tape' || width(boxes[i]) > width(front) * 0.8)
        add('stands out from the floor', distance(colour(i), floor), 'band');
    for (const i of outer) add('clear edges', distance(colour(i), floor), `${shapes[i].part} and floor`);
  }
  for (const { what, own } of whole)
    for (const i of own)
      // A band is part of the bowl's own colour, so it may be closer to it than a print.
      if (width(boxes[i]) > width(front) * 0.8) add('clear edges', distance(colour(i), colour(face)), 'band and front');
      else add('print is readable', nearest(shapes[i], shapes[face]), what);
  for (const i of of('tape')) add('clear edges', distance(colour(i), colour(face)), 'tape and front');
  for (const i of of('pattern').slice(0, 1)) {
    add('patterns go deeper', lab(colour(face))[0] - lab(colour(i))[0], 'pattern');
    add('quiet pattern', distance(colour(i), colour(face)), 'pattern');
    for (const floor of FLOOR) add('stands out from the floor', distance(colour(i), floor), 'pattern');
    for (const { what, own } of whole) add('print is readable', distance(colour(own[0]), colour(i)), `${what} on pattern`);
  }
  for (const i of of('opening', 'inside'))
    if (!inRim || shapes[i].part === 'opening')
      add('clear edges', distance(colour(i), ends(fill)[0]), `${shapes[i].part} and front`);
  if (inRim) {
    for (const i of of('contents')) {
      if (shapes[i].fill !== FOOD) add('food is not bowl', distance(colour(i), FOOD), 'tail and food');
      add('food is not bowl', distance(colour(i), colour(face)), `${shapes[i].fill === FOOD ? 'food' : 'tail'} and bowl`);
    }
    for (const i of of('inside')) add('food is not bowl', distance(colour(i), FOOD), 'empty and full');
    if (isBed) for (const i of of('inside')) for (const floor of FLOOR) add('not the floor', distance(colour(i), floor), 'cushion');
  }
  for (const o of of('opening'))
    for (const i of of('contents', ...(inRim ? (['inside'] as const) : [])).slice(0, 1))
      add('clear edges', nearest(shapes[i], shapes[o]), `${shapes[i].part} and opening`);
  return found;
}

/** A thing on the wall is far away: it is drawn at half the size of the same thing on the floor. */
export const sizeShown = ({ scale, hangs }: Kit) => (hangs ? scale / 2 : scale);

export const measure = (shapes: readonly Shape[], scale: number): Reading[] => [
  ...measureShape(shapes, scale),
  ...measureColour(shapes),
];

export const problems = (kit: Kit, traits: Traits): Reading[] =>
  measure(kit.draw(traits), sizeShown(kit)).filter(broken);
