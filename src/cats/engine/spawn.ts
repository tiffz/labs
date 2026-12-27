import { createRoom } from '../furniture/room';
import type { EntityId, World } from './ECS';

/** The room every player starts in. */
export const DEFAULT_ROOM_SEED = 2280;

export function spawnCat(
  world: World,
  initial: { x: number; y: number; z: number }
): EntityId {
  const id = world.entities.create();
  world.transforms.set(id, { x: initial.x, y: initial.y, z: initial.z });
  world.renderables.set(id, { kind: 'cat' });
  world.shadows.set(id, {});
  world.cats.set(id, { state: 'idle' });
  world.catIntents.set(id, {});
  return id;
}

/** Furnishes the world from a seed, replacing any furniture already there. */
export function spawnRoom(world: World, seed: number): void {
  for (const [id, { furniture }] of [...world.renderables.entries()]) {
    if (!furniture) continue;
    world.renderables.delete(id);
    world.transforms.delete(id);
  }
  const { palette, furniture } = createRoom(seed);
  world.room = { seed, palette };
  for (const item of furniture) {
    const id = world.entities.create();
    world.renderables.set(id, { kind: item.kind, furniture: item });
    // Last, because setting a furniture transform is what tells React to redraw.
    world.transforms.set(id, { x: item.x, y: item.y, z: item.z });
  }
}
