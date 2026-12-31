/**
 * Colours a generated thing may be. `rules.ts` measures every one, so a new colour that is hard to
 * read, purple, green or darker than the cat allows fails a test.
 */
export interface Tone {
  face: readonly [top: string, bottom: string];
  /** For patterns, where the band is paler than the front. */
  deep?: string;
  /** Printed inside the face. */
  ink: string;
  /** Tape and bands. They reach the edge, so they must stand out from the floor as well. */
  band: string;
}

const CREAM = '#fff3e2';
const BROWN = '#91664e';

export const CARD = {
  kraft: { face: ['#ecbc8a', '#e0aa76'], ink: BROWN, band: '#b4855e' },
  peach: { face: ['#f7b09a', '#ed9d88'], ink: CREAM, band: '#b97962' },
  cocoa: { face: ['#cd9063', '#b78058'], deep: '#96694c', ink: CREAM, band: '#8f6041' },
  honey: { face: ['#f5b959', '#e6a951'], ink: BROWN, band: '#ad7e46' },
  rose: { face: ['#f0abb9', '#e49bab'], ink: CREAM, band: '#b67485' },
  butter: { face: ['#f8d667', '#f0c959'], ink: BROWN, band: '#cd993e' },
  brick: { face: ['#f68d7d', '#dd8579'], ink: CREAM, band: '#a65b51' },
  sky: { face: ['#a0d2ea', '#8bc1de'], ink: CREAM, band: '#6b98b3' },
  'hot pink': { face: ['#ff91b7', '#f97ca2'], ink: CREAM, band: '#c15d7c' },
  dusk: { face: ['#8fadc6', '#809db8'], deep: '#627c95', ink: CREAM, band: '#5f7b97' },
} satisfies Record<string, Tone>;

export const GLAZE = {
  rose: { face: ['#f2b3c1', '#e79eaf'], ink: CREAM, band: '#b97788' },
  terracotta: { face: ['#f2ac82', '#e69b73'], ink: CREAM, band: '#b27457' },
  honey: { face: ['#f3c47d', '#e7af65'], ink: BROWN, band: '#b58551' },
  sky: { face: ['#a0d2ea', '#8bc1de'], ink: CREAM, band: '#6b98b3' },
  'hot pink': { face: ['#ff91b7', '#f97ca2'], ink: CREAM, band: '#c15d7c' },
  dusk: { face: ['#8fadc6', '#809db8'], ink: CREAM, band: '#5f7b97' },
} satisfies Record<string, Tone>;

/** What shows inside cardboard. */
export const INSIDE = '#71513e';
export const LABEL = CREAM;
export const FOOD = '#91644c';
export const TAIL = '#70adcd';
/** For a bowl that is blue already. */
export const TAIL_ON_BLUE = '#ea976c';

/** Borrowed from the room: the plant on the bookcase, the scratching post, the cat bed and the counter. */
export const LEAF = ['#9cbe8e', '#aaca9b'] as const;
export const ROPE = ['#df9d6d', '#c2896a'] as const;
export const PINK_PAD = ['#f0b7bb', '#e4a5aa'] as const;
export const TOY = '#ff85ca';
export const CUSHION = '#fff6e8';
export const WOOD = ['#edb882', '#dfa771'] as const;

/** The floor, from the back wall to the front. Matches `styles/cats.css`; a test compares them. */
export const FLOOR = ['#f9e9d6', '#f2dac2'] as const;
