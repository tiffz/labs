import { useCallback, useEffect, useRef } from 'react';
import type { World } from '../engine';
import { syncItems } from '../engine/spawn';
import type { OwnedItem } from '../game/items';

function wish(world: World, changes: object): void {
  const cat = [...world.cats.entries()][0]?.[0];
  if (cat) world.catWishes.set(cat, { ...world.catWishes.get(cat), ...changes });
}

/** What to call when you pet the cat. */
export const usePetCat = (world: World) => useCallback(() => wish(world, { petted: true }), [world]);

interface CatLife {
  world: World;
  items: readonly OwnedItem[];
  /** False while the player leads: with the wand, or the arrow keys. */
  free: boolean;
  isDrowsy: boolean;
  isSleeping: boolean;
}

/** Puts your things in the room, and tells the cat what is going on. */
export function useCatLife({ world, items, free, isDrowsy, isSleeping }: CatLife) {
  const isFirst = useRef(true);
  useEffect(() => {
    const changed = syncItems(world, items);
    // What a save brings back is not new.
    if (!isFirst.current && changed.length > 0) wish(world, { curious: changed[changed.length - 1], noticed: false });
    isFirst.current = false;
  }, [world, items]);

  useEffect(() => {
    const prefersStill = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    wish(world, { free: free && !prefersStill, sleepy: isDrowsy || isSleeping, asleep: isSleeping });
  }, [world, free, isDrowsy, isSleeping]);

  useEffect(() => {
    if (isSleeping) document.dispatchEvent(new CustomEvent('cat-uses', { detail: 'sleep' }));
  }, [isSleeping]);
}
