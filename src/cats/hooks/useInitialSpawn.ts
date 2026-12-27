import { useRef } from 'react';
import type { World } from '../engine';
import { DEFAULT_ROOM_SEED, spawnCat, spawnRoom } from '../engine/spawn';

/**
 * Ensures a cat and a furnished room exist in the ECS world.
 * Runs only once per mount (idempotent if entities already exist).
 */
export function useInitialSpawn(world: World, catPosition: { x: number; y: number; z: number }) {
  const spawnedRef = useRef(false);

  if (!spawnedRef.current) {
    const existing = Array.from(world.renderables.entries()).find(([, r]) => r.kind === 'cat');
    if (!existing) spawnCat(world, catPosition);
    if (!world.room) spawnRoom(world, DEFAULT_ROOM_SEED);
    spawnedRef.current = true;
  }
}
