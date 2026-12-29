import { useCallback, useEffect, useRef } from 'react';
import type { World } from '../engine';
import { syncItems } from '../engine/spawn';
import type { OwnedItem } from '../game/items';

const findCat = (world: World) => [...world.cats.entries()][0]?.[0];

interface CatLife {
  world: World;
  items: readonly OwnedItem[];
  /** False while the player leads: with the wand, or the arrow keys. */
  free: boolean;
  isDrowsy: boolean;
  isSleeping: boolean;
}

/** Puts your things in the room, and tells the cat what is going on. Returns what to call on a pet. */
export function useCatLife({ world, items, free, isDrowsy, isSleeping }: CatLife) {
  const wish = useCallback(
    (changes: object) => {
      const cat = findCat(world);
      if (cat) world.catWishes.set(cat, { ...world.catWishes.get(cat), ...changes });
    },
    [world]
  );

  const isFirst = useRef(true);
  useEffect(() => {
    const changed = syncItems(world, items);
    // What a save brings back is not new.
    if (!isFirst.current && changed.length > 0) wish({ curious: changed[changed.length - 1], noticed: false });
    isFirst.current = false;
  }, [world, items, wish]);

  useEffect(() => {
    const prefersStill = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    wish({ free: free && !prefersStill, sleepy: isDrowsy || isSleeping, asleep: isSleeping });
  }, [wish, free, isDrowsy, isSleeping]);

  useEffect(() => {
    if (isSleeping) document.dispatchEvent(new CustomEvent('cat-uses', { detail: 'sleep' }));
  }, [isSleeping]);

  return useCallback(() => wish({ petted: true }), [wish]);
}
