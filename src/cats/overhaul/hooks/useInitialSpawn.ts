import { useState } from 'react';
import type { World } from '../engine';
import { spawnCat, spawnRoom } from '../engine/spawn';
import { DEFAULT_ROOM_SEED } from '../furniture/room';

function spawnMissing(world: World, catPosition: { x: number; y: number; z: number }): true {
  const existing = Array.from(world.renderables.entries()).find(([, r]) => r.kind === 'cat');
  if (!existing) spawnCat(world, catPosition);
  if (!world.room) spawnRoom(world, DEFAULT_ROOM_SEED);
  return true;
}

/**
 * Ensures a cat and a furnished room exist in the ECS world before the first paint.
 * Runs only once per mount (idempotent if entities already exist).
 */
export function useInitialSpawn(world: World, catPosition: { x: number; y: number; z: number }) {
  useState(() => spawnMissing(world, catPosition));
}
