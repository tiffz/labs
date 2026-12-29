import type { FC } from 'react';
import { BookshelfArt } from './art/Bookshelf';
import { CatBedArt, CatBedFront } from './art/CatBed';
import { CouchArt } from './art/Couch';
import { CounterArt } from './art/Counter';
import { DoorArt } from './art/Door';
import { LampArt } from './art/Lamp';
import { PaintingArt } from './art/Painting';
import { RugArt } from './art/Rug';
import { ScratchingPostArt } from './art/ScratchingPost';
import { WindowArt } from './art/Window';
import type { Spot } from './spots';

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
  /** The part in front of a cat that is inside. */
  Front?: FC;
  spots?: readonly Spot[];
}

const piece = (
  Art: FC,
  [left, right, bottom, top]: [number, number, number, number],
  { scale = 1, ...rest }: Partial<Pick<Piece, 'scale' | 'Front' | 'spots'>> = {}
): Piece => ({ Art, bounds: { left, right, bottom, top }, scale, ...rest });

/** Every room has one of each. */
export const ROOM_PIECES = {
  couch: piece(CouchArt, [0, 480, 0, 178], {
    spots: [130, 350].map((x) => ({ use: 'on', x, y: 57, sleep: true })),
  }),
  bookshelf: piece(BookshelfArt, [0, 320, 0, 640]),
  counter: piece(CounterArt, [0, 400, 0, 240], {
    spots: [100, 300].map((x) => ({ use: 'on', x, y: 238 })),
  }),
  lamp: piece(LampArt, [0, 32, 0, 40], { scale: 4.67 }),
  door: piece(DoorArt, [0, 240, 0, 570]),
  'scratching post': piece(ScratchingPostArt, [10, 70, 0, 110]),
  window: piece(WindowArt, [-8, 638, 0, 480]),
  painting: piece(PaintingArt, [0, 140, 0, 100], { scale: 1.25 }),
  rug: piece(RugArt, [8, 492, 4, 104], { scale: 0.673 }),
} satisfies Record<string, Piece>;

/** Things you buy, which join a room that is already furnished. */
export const PIECES = {
  ...ROOM_PIECES,
  'cat bed': piece(CatBedArt, [2, 198, 0, 95], {
    scale: 0.86,
    Front: CatBedFront,
    spots: [{ use: 'in', x: 100, y: 22, sleep: true }],
  }),
} satisfies Record<string, Piece>;

export type FurnitureKind = keyof typeof PIECES;
