import { createRoom, type PlacedFurniture } from '../furniture/room';
import type { OwnedItem } from '../game/items';
import { isTrying } from '../game/tries';
import type { EntityId, World } from './ECS';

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

/** Adds one piece to the room, unless the room already has it. Says which entity it became. */
export function spawnFurniture(world: World, item: PlacedFurniture): EntityId | undefined {
  const isHere = [...world.renderables.entries()].some(
    ([, { furniture }]) => furniture?.kind === item.kind
  );
  if (isHere) return undefined;
  const id = world.entities.create();
  world.renderables.set(id, { kind: item.kind, furniture: item });
  // Last, because setting a furniture transform is what tells React to redraw.
  world.transforms.set(id, { x: item.x, y: item.y, z: item.z });
  return id;
}

/** Has the camera show you something you just bought. A proposal, see `TRY.md`. */
export function showArrival(world: World, id: EntityId): void {
  if (isTrying('things')) world.arrival = id;
}

/** Furnishes the world from a seed, replacing any furniture already there. */
export function spawnRoom(world: World, seed: number): void {
  for (const [id, { furniture }] of [...world.renderables.entries()]) {
    if (!furniture) continue;
    world.renderables.delete(id);
    world.transforms.delete(id);
  }
  const { furniture } = createRoom(seed);
  world.room = { seed };
  for (const item of furniture) spawnFurniture(world, item);
}

/** Tells React to draw a thing again. */
export function redraw(world: World, id: EntityId): void {
  const at = world.transforms.get(id);
  if (at) world.transforms.set(id, { ...at });
}

/** Makes the room hold exactly these items. Returns the entities that are new or look different. */
export function syncItems(world: World, items: readonly OwnedItem[]): EntityId[] {
  const here = new Map<string, EntityId>();
  for (const [id, { owned }] of world.renderables.entries()) if (owned) here.set(owned.id, id);
  const changed: EntityId[] = [];
  for (const item of items) {
    if (!item.at) continue;
    const known = here.get(item.id);
    here.delete(item.id);
    if (known && world.renderables.get(known)?.owned === item) continue;
    const id = known ?? world.entities.create();
    world.renderables.set(id, { kind: item.thing, owned: item });
    world.transforms.set(id, { x: item.at.x, y: item.at.y ?? 0, z: item.at.z });
    changed.push(id);
  }
  for (const id of here.values()) {
    world.renderables.delete(id);
    world.transforms.delete(id);
  }
  // Taking something away changes no transform, so ask for one redraw.
  if (here.size > 0) {
    const [first] = [...world.renderables.entries()].filter(([, { furniture }]) => furniture);
    if (first) redraw(world, first[0]);
  }
  return changed;
}
