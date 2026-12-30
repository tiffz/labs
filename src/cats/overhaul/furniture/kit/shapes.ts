/** Drawings as data, so the style rules can measure any of them without a browser. y grows upward. */

/** What a shape is for. The style rules differ by part. */
export type Part =
  /** The one flat front face. */
  | 'face'
  /** A visible top: an open box, or a bowl's rim. */
  | 'opening'
  /** The front of a tipped box, or what shows through a hole. */
  | 'inside'
  | 'flap'
  | 'tape'
  /** Printed on the face. */
  | 'mark'
  /** Quiet shapes all over the face, in nearly its own colour. */
  | 'pattern'
  /** Something held: food, or a smaller box. */
  | 'contents'
  /** Of a plant. The only thing that may be green. */
  | 'leaf'
  /** An edge or a lid across the front, or a tray before it. */
  | 'rim'
  /** Stands up out of a dish. */
  | 'bump'
  /** Behind a window. */
  | 'food'
  | 'post'
  /** A shelf, seen edge-on. */
  | 'pad'
  | 'string'
  | 'toy';

/** One colour, or a fade from top to bottom. */
export type Fill = string | readonly [top: string, bottom: string];

/** The first entry is a point. After that, two numbers draw a line and six draw a curve. */
export type Outline = readonly (readonly number[])[];

export interface Shape {
  part: Part;
  outline: Outline;
  fill: Fill;
}

export interface Box {
  left: number;
  right: number;
  bottom: number;
  top: number;
}

export const toPath = (outline: Outline): string =>
  `${outline
    .map((step, i) => `${i === 0 ? 'M' : step.length === 6 ? 'C' : 'L'}${step.map((n) => +n.toFixed(2)).join(' ')}`)
    .join('')}Z`;

const CURVE_STEPS = 6;
/** The rules ask for the same outline many times. */
const cut = new WeakMap<Outline, [number, number][]>();

/** The outline as points, with curves cut into short lines. */
export function toPoints(outline: Outline): [number, number][] {
  const known = cut.get(outline);
  if (known) return known;
  const points: [number, number][] = [];
  for (const step of outline) {
    if (step.length !== 6) {
      points.push([step[0], step[1]]);
      continue;
    }
    const [x0, y0] = points[points.length - 1];
    const [x1, y1, x2, y2, x3, y3] = step;
    for (let i = 1; i <= CURVE_STEPS; i++) {
      const t = i / CURVE_STEPS;
      const u = 1 - t;
      const at = (a: number, b: number, c: number, d: number) =>
        u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
      points.push([at(x0, x1, x2, x3), at(y0, y1, y2, y3)]);
    }
  }
  cut.set(outline, points);
  return points;
}

export function boxOf(outlines: readonly Outline[]): Box {
  const box = { left: Infinity, right: -Infinity, bottom: Infinity, top: -Infinity };
  for (const outline of outlines)
    for (const [x, y] of toPoints(outline)) {
      if (x < box.left) box.left = x;
      if (x > box.right) box.right = x;
      if (y < box.bottom) box.bottom = y;
      if (y > box.top) box.top = y;
    }
  return box;
}

/** Whether a point is inside an outline already cut into points. */
export function contains(points: readonly [number, number][], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ax, ay] = points[i];
    const [bx, by] = points[j];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

/** A rectangle with slightly soft corners. */
export function rect(left: number, bottom: number, w: number, h: number, soft = 0): Outline {
  const r = Math.min(soft, w / 2, h / 2);
  const [right, top] = [left + w, bottom + h];
  if (r === 0) return [[left, bottom], [right, bottom], [right, top], [left, top]];
  return [
    [left + r, bottom],
    [right - r, bottom],
    [right, bottom, right, bottom, right, bottom + r],
    [right, top - r],
    [right, top, right, top, right - r, top],
    [left + r, top],
    [left, top, left, top, left, top - r],
    [left, bottom + r],
    [left, bottom, left, bottom, left + r, bottom],
  ];
}

const ROUND = 0.5523;

export const oval = (x: number, y: number, rx: number, ry: number): Outline => [
  [x - rx, y],
  [x - rx, y + ry * ROUND, x - rx * ROUND, y + ry, x, y + ry],
  [x + rx * ROUND, y + ry, x + rx, y + ry * ROUND, x + rx, y],
  [x + rx, y - ry * ROUND, x + rx * ROUND, y - ry, x, y - ry],
  [x - rx * ROUND, y - ry, x - rx, y - ry * ROUND, x - rx, y],
];

/** Moves an outline drawn around 0,0 into place. */
export const place = (outline: Outline, x: number, y: number, size = 1, mirror = false): Outline =>
  outline.map((step) => step.map((n, i) => (i % 2 ? y + n * size : x + n * size * (mirror ? -1 : 1))));
