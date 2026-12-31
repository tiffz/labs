import { useCallback, useEffect, useRef } from 'react';
import type { World } from '../engine';
import { syncItems } from '../engine/spawn';
import type { OwnedItem } from '../game/items';
import { isTrying } from '../game/tries';

function wish(world: World, changes: object): void {
  const cat = [...world.cats.entries()][0]?.[0];
  if (cat) world.catWishes.set(cat, { ...world.catWishes.get(cat), ...changes });
}

/** What to call when you pet the cat. */
export const usePetCat = (world: World) => useCallback(() => wish(world, { petted: true }), [world]);

/** How near its paws count, in pixels. */
const PAW_REACH = 30;

/** Whether the cat's body meets the feather on the screen. */
function hasFeather(): boolean {
  const feather = document.querySelector('.wand-toy')?.getBoundingClientRect();
  const body = document.querySelector('[data-testid="cat-body"]')?.getBoundingClientRect();
  if (!feather || !body) return false;
  return (
    feather.right > body.left - PAW_REACH &&
    feather.left < body.right + PAW_REACH &&
    feather.bottom > body.top - PAW_REACH &&
    feather.top < body.bottom + PAW_REACH
  );
}

/** Says the cat has the feather, once it is back on the floor, if it reached it on the way. The leap lasts longer than its animation. */
export function useCaughtFeather(world: World) {
  const stopWaiting = useRef(() => {});
  useEffect(() => () => stopWaiting.current(), [world]);
  return useCallback(() => {
    const [cat] = [...world.cats.entries()][0] ?? [];
    const stop = () => window.removeEventListener('world-tick', tell);
    let isCaught = false;
    const tell = () => {
      isCaught ||= hasFeather();
      if (cat && (world.transforms.get(cat)?.y ?? 0) > 0.5) return;
      stop();
      if (isCaught) document.dispatchEvent(new CustomEvent('cat-pounce-complete'));
    };
    stopWaiting.current();
    stopWaiting.current = stop;
    window.addEventListener('world-tick', tell);
    tell();
  }, [world]);
}

interface CatLife {
  world: World;
  items: readonly OwnedItem[];
  /** False while the player leads: with the wand, or the arrow keys. */
  free: boolean;
  isDrowsy: boolean;
  isSleeping: boolean;
  /** The ending: it comes to the front of the rug, and stays there. */
  isCalled?: boolean;
  /** You are reading the last form: it stays where it is. */
  isStill?: boolean;
}

/** Puts your things in the room, and tells the cat what is going on. */
export function useCatLife({ world, items, free, isDrowsy, isSleeping, isCalled = false, isStill = false }: CatLife) {
  const isFirst = useRef(true);
  useEffect(() => {
    const changed = syncItems(world, items);
    // What a save brings back is not new.
    if (!isFirst.current && changed.length > 0) {
      wish(world, { curious: changed[changed.length - 1], noticed: false });
      if (isTrying('things')) world.arrival = changed[changed.length - 1];
    }
    isFirst.current = false;
  }, [world, items]);

  useEffect(() => {
    const prefersStill = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    wish(world, {
      free: free && !prefersStill,
      sleepy: isDrowsy || isSleeping,
      asleep: isSleeping,
      called: isCalled,
      still: prefersStill,
      waits: isStill,
    });
  }, [world, free, isDrowsy, isSleeping, isCalled, isStill]);

  useEffect(() => {
    // The ending has its own line for this.
    if (isSleeping && !isCalled) document.dispatchEvent(new CustomEvent('cat-uses', { detail: 'sleep' }));
  }, [isSleeping, isCalled]);
}
