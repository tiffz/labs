import type { FC } from 'react';
import type { Renderable } from '../engine/ECS';
import type { Traits } from './kit/kit';
import { ALL_KITS, type KitThing } from './kit/kits';
import { boxOf, type Shape } from './kit/shapes';
import { PIECES, type Bounds, type Piece } from './pieces';
import type { Spot } from './spots';

/** Everything needed to draw a thing and to sit in it, whether drawn by hand or generated. */
export interface Look {
  /** Everything about it, for people who cannot see it. */
  label: string;
  /** What you would call it. */
  name: string;
  bounds: Bounds;
  /** It hangs on the wall. */
  hangs?: boolean;
  /** World units per drawing unit, before perspective. */
  scale: number;
  spots: readonly Spot[];
  /** Generated things are shapes. Hand-drawn ones are a component. */
  whole: readonly Shape[] | FC;
  /** The part in front of a cat that is inside. */
  front?: readonly Shape[] | FC;
}

const known = new WeakMap<Traits, Look>();

export function kitLook(thing: KitThing, traits: Traits): Look {
  const cached = known.get(traits);
  if (cached) return cached;
  const kit = ALL_KITS[thing];
  const shapes = kit.draw(traits);
  const { left, right, top } = boxOf(shapes.map(({ outline }) => outline));
  const look: Look = {
    label: kit.describe(traits),
    name: `${traits.picks.colour} ${kit.name.toLowerCase()}`,
    bounds: { left, right, bottom: 0, top },
    scale: kit.scale,
    hangs: kit.hangs,
    spots: kit.spots(traits),
    whole: shapes,
    // Shapes are listed from back to front. The cat is behind the face, and the flaps fold round it.
    // A bed's ears are at the back, behind its cushion.
    front: [
      ...shapes.filter(({ part }, i) => part === 'flap' && !shapes.slice(i).some((later) => later.part === 'pad')),
      ...shapes.slice(shapes.findIndex(({ part }) => part === 'face')),
    ],
  };
  known.set(traits, look);
  return look;
}

/** Null for the cat and anything else that is not furniture. */
export function lookOf({ furniture, owned }: Renderable): Look | null {
  if (owned) return kitLook(owned.thing, owned.traits);
  if (!furniture) return null;
  const { Art, Front, bounds, scale, spots = [] }: Piece = PIECES[furniture.kind];
  return { label: furniture.kind, name: furniture.kind, bounds, scale, spots, whole: Art, front: Front };
}
