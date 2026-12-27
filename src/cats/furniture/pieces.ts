import type { FC } from 'react';
import { BookshelfArt } from './art/Bookshelf';
import { CouchArt } from './art/Couch';
import { CounterArt } from './art/Counter';
import { DoorArt } from './art/Door';
import { LampArt } from './art/Lamp';
import { CatPortraitArt, LandscapeArt } from './art/Painting';
import { RugArt } from './art/Rug';
import { ScratchingPostArt } from './art/ScratchingPost';
import { WindowArt } from './art/Window';

/** The box a drawing fills, in its own units. y grows upward, and pieces stand on y = 0. */
export interface Bounds {
  left: number;
  right: number;
  bottom: number;
  top: number;
}

export interface Piece {
  Art: FC;
  /** `e2e/cats-furniture.spec.ts` measures the art in a browser and fails if this is wrong. */
  bounds: Bounds;
  /** World units per drawing unit, before perspective. */
  scale: number;
  shadow: boolean;
}

const piece = (
  Art: FC,
  [left, right, bottom, top]: [number, number, number, number],
  { scale = 1, shadow = false } = {}
): Piece => ({ Art, bounds: { left, right, bottom, top }, scale, shadow });

export const PIECES = {
  couch: piece(CouchArt, [0, 480, 0, 190], { shadow: true }),
  bookshelf: piece(BookshelfArt, [0, 320, 0, 640], { shadow: true }),
  counter: piece(CounterArt, [0, 400, 0, 240], { shadow: true }),
  lamp: piece(LampArt, [0, 32, 0, 40], { scale: 4.67 }),
  door: piece(DoorArt, [0, 240, 0, 570]),
  'scratching post': piece(ScratchingPostArt, [10, 70, 0, 110], {
    shadow: true,
  }),
  window: piece(WindowArt, [-8, 638, 0, 480]),
  portrait: piece(CatPortraitArt, [0, 100, 0, 140], { scale: 1.25 }),
  landscape: piece(LandscapeArt, [0, 140, 0, 100], { scale: 1.25 }),
  rug: piece(RugArt, [8, 492, 4, 104], { scale: 0.673 }),
} satisfies Record<string, Piece>;

export type FurnitureKind = keyof typeof PIECES;
