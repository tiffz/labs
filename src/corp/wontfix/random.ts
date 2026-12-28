/** mulberry32, with its state in the game so a seed replays exactly. */
export type Seeded = { rng: number };

export function random(g: Seeded): number {
  g.rng = (g.rng + 0x6d2b79f5) | 0;
  let t = Math.imul(g.rng ^ (g.rng >>> 15), 1 | g.rng);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
/** A whole number from low to high, both included. */
export const between = (g: Seeded, low: number, high: number) =>
  low + Math.floor(random(g) * (high - low + 1));
export const pick = <T>(g: Seeded, list: readonly T[]): T =>
  list[Math.floor(random(g) * list.length)];
export function shuffle<T>(g: Seeded, list: readonly T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = between(g, 0, i);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
