import type { Rng } from './rng';

/** A colour in OKLCH, where equal steps in lightness look equal. */
export interface Color {
  l: number;
  c: number;
  h: number;
  css: string;
}

export interface Palette {
  wall: Color;
  skirting: Color;
  floor: Color;
  /** Upholstery: the room's lead colour. */
  main: Color;
  /** Rug, pots, curtains and other small things. */
  accent: Color;
  wood: Color;
  metal: Color;
  cream: Color;
  leaf: Color;
  ink: Color;
}

export function color(l: number, c: number, h: number): Color {
  const hue = ((h % 360) + 360) % 360;
  return {
    l,
    c,
    h: hue,
    css: `oklch(${l.toFixed(3)} ${c.toFixed(3)} ${hue.toFixed(1)})`,
  };
}

export const shade = (base: Color, by: number): Color =>
  color(
    Math.min(0.97, Math.max(0.15, base.l + by)),
    base.c * (by > 0 ? 0.85 : 1.05),
    base.h
  );

/** Distance in OKLab: 0 is the same colour; below about 0.05 two flat shapes blur together. */
export function colorDistance(a: Color, b: Color): number {
  const rad = Math.PI / 180;
  return Math.hypot(
    a.l - b.l,
    a.c * Math.cos(a.h * rad) - b.c * Math.cos(b.h * rad),
    a.c * Math.sin(a.h * rad) - b.c * Math.sin(b.h * rad)
  );
}

/** Rose, terracotta, sage, teal, dusty blue, mauve. */
const LEAD_HUES = [12, 35, 150, 200, 250, 310] as const;
const ACCENT_OFFSETS = [-40, 40, 150, 180] as const;

/** Mid-lightness yellows read as olive mud, so no fabric uses them. */
const isMuddy = (hue: number) => hue >= 70 && hue <= 130;

/** Pairs that sit against each other in a room, and how far apart they must stay. */
export function paletteProblems(p: Palette): string[] {
  const rules: Array<[keyof Palette, keyof Palette, number]> = [
    ['main', 'wall', 0.2],
    ['accent', 'wall', 0.17],
    ['main', 'accent', 0.07],
    ['wood', 'floor', 0.12],
    ['wall', 'floor', 0.09],
  ];
  return [
    ...rules
      .filter(([a, b, min]) => colorDistance(p[a], p[b]) < min)
      .map(([a, b]) => `${a} is too close to ${b}`),
    ...(['main', 'accent'] as const)
      .filter((k) => isMuddy(p[k].h))
      .map((k) => `${k} is muddy`),
  ];
}

function drawPalette(rng: Rng): Palette {
  const lead = rng.pick(LEAD_HUES);
  const accentHue = rng.pick(
    ACCENT_OFFSETS.map((offset) => (lead + offset + 360) % 360).filter(
      (hue) => !isMuddy(hue)
    )
  );
  const warm = rng.pick([40, 60, 75]);
  const wall = color(0.94, 0.025, rng.pick([warm, lead]));
  return {
    wall,
    skirting: shade(wall, -0.06),
    floor: color(rng.float(0.78, 0.84), 0.05, warm),
    main: color(rng.float(0.62, 0.72), rng.float(0.07, 0.1), lead),
    accent: color(rng.float(0.66, 0.76), rng.float(0.08, 0.11), accentHue),
    wood: color(rng.pick([0.42, 0.54, 0.66]), 0.075, rng.pick([50, 58, 65])),
    metal: color(0.45, 0.015, 60),
    cream: color(0.96, 0.025, 85),
    leaf: color(rng.float(0.52, 0.62), 0.1, rng.float(135, 155)),
    ink: color(0.3, 0.03, 30),
  };
}

export function createPalette(rng: Rng): Palette {
  for (let attempt = 0; attempt < 200; attempt++) {
    const palette = drawPalette(rng);
    if (paletteProblems(palette).length === 0) return palette;
  }
  throw new Error(
    'No palette met the contrast rules: they contradict the colour ranges'
  );
}
