import type { Color } from './palette';

/**
 * Furniture art as data, so its size is measured from the drawing and never typed in beside it.
 * y grows downward, as in SVG, and pieces stand on y = 0, so they are drawn at negative y.
 */
export type PathCommand =
  | ['M' | 'L', number, number]
  | ['Q', number, number, number, number]
  | ['C', number, number, number, number, number, number]
  | ['Z'];

type Form =
  | { type: 'rect'; x: number; y: number; w: number; h: number; r: number }
  | { type: 'ellipse'; cx: number; cy: number; rx: number; ry: number }
  | { type: 'path'; d: PathCommand[] };

export type Shape = Form & {
  fill: string;
  /** Moves the shape's own origin to x, y, then turns it by `turn` degrees. */
  at?: { x: number; y: number; turn: number };
};

export interface Bounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface Piece {
  shapes: Shape[];
  bounds: Bounds;
  /** Where a lamp lights the wall, if it does. */
  glow?: { x: number; y: number; r: number };
}

export const rect = (
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: Color
): Shape => ({
  type: 'rect',
  x,
  y,
  w,
  h,
  r,
  fill: fill.css,
});

export const ellipse = (
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  fill: Color
): Shape => ({
  type: 'ellipse',
  cx,
  cy,
  rx,
  ry,
  fill: fill.css,
});

export const path = (d: PathCommand[], fill: Color): Shape => ({
  type: 'path',
  d,
  fill: fill.css,
});

export const polygon = (points: Array<[number, number]>, fill: Color): Shape =>
  path(
    [...points.map(([x, y], i): PathCommand => [i ? 'L' : 'M', x, y]), ['Z']],
    fill
  );

export const place = (
  shapes: Shape[],
  x: number,
  y: number,
  turn = 0
): Shape[] => shapes.map((shape) => ({ ...shape, at: { x, y, turn } }));

type Point = [number, number];

function pathPoints(commands: PathCommand[]): Point[] {
  const points: Point[] = [];
  let from: Point = [0, 0];
  for (const command of commands) {
    if (command[0] === 'Z') continue;
    const n = command.slice(1) as number[];
    const controls: Point[] = [from];
    for (let i = 0; i < n.length; i += 2) controls.push([n[i], n[i + 1]]);
    const end = controls[controls.length - 1];
    if (controls.length > 2) {
      // De Casteljau at even steps: works for both curve types.
      for (let step = 1; step < 24; step++) {
        let level = controls;
        while (level.length > 1) {
          level = level
            .slice(1)
            .map(([x, y], i): Point => [
              level[i][0] + ((x - level[i][0]) * step) / 24,
              level[i][1] + ((y - level[i][1]) * step) / 24,
            ]);
        }
        points.push(level[0]);
      }
    }
    points.push(end);
    from = end;
  }
  return points;
}

function outline(shape: Shape): Point[] {
  let points: Point[];
  if (shape.type === 'rect') {
    const { x, y, w, h } = shape;
    points = [
      [x, y],
      [x + w, y],
      [x, y + h],
      [x + w, y + h],
    ];
  } else if (shape.type === 'ellipse') {
    points = Array.from({ length: 32 }, (_, i): Point => {
      const angle = (i * Math.PI) / 16;
      return [
        shape.cx + shape.rx * Math.cos(angle),
        shape.cy + shape.ry * Math.sin(angle),
      ];
    });
  } else {
    points = pathPoints(shape.d);
  }
  if (!shape.at) return points;
  const { x, y, turn } = shape.at;
  const cos = Math.cos((turn * Math.PI) / 180);
  const sin = Math.sin((turn * Math.PI) / 180);
  return points.map(([px, py]) => [
    x + px * cos - py * sin,
    y + px * sin + py * cos,
  ]);
}

export function boundsOf(shapes: Shape[]): Bounds {
  const points = shapes.flatMap(outline);
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  };
}

export const createPiece = (shapes: Shape[], glow?: Piece['glow']): Piece => ({
  shapes,
  bounds: boundsOf(shapes),
  ...(glow && { glow }),
});
