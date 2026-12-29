import { createRng } from '../rng';
import type { Shape } from './shapes';
import type { Tone } from './palette';
import type { Spot } from '../spots';

export type Picks = Record<string, string>;

/**
 * Everything that makes one thing look the way it does. Save this, never a seed: then changing the
 * odds or adding options cannot change a thing someone already owns.
 */
export interface Traits {
  picks: Picks;
  w: number;
  h: number;
}

/** How often each option turns up, against the others in its row. */
export type Options = Record<string, number>;

export interface Clash {
  why: string;
  /** Must be false for picks that are not made yet. */
  when: (picks: Partial<Picks>) => boolean;
}

export interface Kit {
  name: string;
  /** World units per drawing unit, before perspective. */
  scale: number;
  /** In the order they are rolled. */
  options: Record<string, Options>;
  sizes: Record<string, { w: readonly [number, number]; h: readonly [number, number] }>;
  tones: Record<string, Tone>;
  clashes: Clash[];
  draw: (traits: Traits, tone?: Tone) => Shape[];
  describe: (traits: Traits) => string;
  /** What the cat can do with it, best first. */
  spots: (traits: Traits) => Spot[];
}

export const clashes = (kit: Kit, picks: Partial<Picks>): string[] =>
  kit.clashes.filter(({ when }) => when(picks)).map(({ why }) => why);

export const draw = (kit: Kit, traits: Traits, tone?: Tone): Shape[] => kit.draw(traits, tone);

/** True when nothing clashes yet and some choice of the remaining options works too. */
function canFinish(kit: Kit, picks: Picks): boolean {
  if (clashes(kit, picks).length > 0) return false;
  const next = Object.keys(kit.options).find((name) => !(name in picks));
  return (
    next === undefined ||
    Object.keys(kit.options[next]).some((option) => canFinish(kit, { ...picks, [next]: option }))
  );
}

/** The same seed always gives the same thing. */
export function roll(kit: Kit, seed: number): Traits {
  const rng = createRng(seed);
  const picks: Picks = {};
  for (const [name, options] of Object.entries(kit.options)) {
    const open = Object.entries(options).filter(
      ([option]) => canFinish(kit, { ...picks, [name]: option })
    );
    if (open.length === 0) throw new Error(`no ${name} fits ${JSON.stringify(picks)}`);
    let left = rng.float(0, 1) * open.reduce((sum, [, weight]) => sum + weight, 0);
    picks[name] = (open.find(([, weight]) => (left -= weight) < 0) ?? open[open.length - 1])[0];
  }
  const { w, h } = kit.sizes[picks.size];
  const between = ([low, high]: readonly [number, number]) => Math.round(rng.float(low, high));
  return { picks, w: between(w), h: between(h) };
}

/** Every set of picks that does not clash. */
export function everyPick(kit: Kit): Picks[] {
  return Object.entries(kit.options).reduce<Picks[]>(
    (found, [name, options]) =>
      found.flatMap((picks) =>
        Object.keys(options)
          .map((option) => ({ ...picks, [name]: option }))
          .filter((next) => clashes(kit, next).length === 0)
      ),
    [{}]
  );
}

/** The four corners of a size, and its middle. */
export function everySize(kit: Kit, size: string): { w: number; h: number }[] {
  const { w, h } = kit.sizes[size];
  return [
    { w: w[0], h: h[0] },
    { w: w[0], h: h[1] },
    { w: w[1], h: h[0] },
    { w: w[1], h: h[1] },
    { w: (w[0] + w[1]) / 2, h: (h[0] + h[1]) / 2 },
  ];
}

/** A short list in which every two options that can meet do meet, at the extremes of size. */
export function everyPair(kit: Kit): Traits[] {
  const all = everyPick(kit);
  const pairsOf = (picks: Picks) => {
    const each = Object.entries(picks).map(([k, v]) => `${k}:${v}`);
    return each.flatMap((a, i) => each.slice(i + 1).map((b) => `${a}+${b}`));
  };
  const pairs = all.map(pairsOf);
  const left = new Set(pairs.flat());
  const chosen: Traits[] = [];
  while (left.size > 0) {
    let best = 0;
    let most = -1;
    pairs.forEach((own, i) => {
      const gain = own.reduce((sum, pair) => sum + (left.has(pair) ? 1 : 0), 0);
      if (gain > most) [best, most] = [i, gain];
    });
    pairs[best].forEach((pair) => left.delete(pair));
    const picks = all[best];
    chosen.push({ picks, ...everySize(kit, picks.size)[chosen.length % 4] });
  }
  return chosen;
}
