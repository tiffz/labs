import type { Fill } from './shapes';

type Lab = [light: number, a: number, b: number];

const known = new Map<string, Lab>();

export function lab(hex: string): Lab {
  const cached = known.get(hex);
  if (cached) return cached;
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  const found: Lab = [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  known.set(hex, found);
  return found;
}

/** How different two colours look. The room's browser test uses the same measure. */
export function distance(a: string, b: string): number {
  const [p, q] = [lab(a), lab(b)];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

export function mix(a: string, b: string, amount: number): string {
  const at = (hex: string, i: number) => parseInt(hex.slice(i, i + 2), 16);
  return `#${[1, 3, 5]
    .map((i) =>
      Math.round(at(a, i) * (1 - amount) + at(b, i) * amount)
        .toString(16)
        .padStart(2, '0')
    )
    .join('')}`;
}

export const ends = (fill: Fill): readonly string[] => (typeof fill === 'string' ? [fill] : fill);
export const middle = (fill: Fill): string =>
  typeof fill === 'string' ? fill : mix(fill[0], fill[1], 0.5);

/** Darker and richer. Mixing in brown or grey looks dirty. */
export const deepen = (hex: string, power = 1.35): string =>
  `#${[1, 3, 5].map((i) => Math.round(255 * (parseInt(hex.slice(i, i + 2), 16) / 255) ** power).toString(16).padStart(2, '0')).join('')}`;

/** Degrees round the colour wheel: 0 pink, 60 orange, 150 green, 250 blue, 310 purple. */
export function hue(hex: string): number {
  const [, a, b] = lab(hex);
  return ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
}
export function strength(hex: string): number {
  const [, a, b] = lab(hex);
  return Math.hypot(a, b);
}
