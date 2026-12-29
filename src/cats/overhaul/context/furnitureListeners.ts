import type { World } from '../engine';

interface Watch {
  listeners: Set<() => void>;
  stop: () => void;
}

const watched = new WeakMap<World, Watch>();

function startWatching(world: World): Watch {
  const listeners = new Set<() => void>();
  const originalSet = world.transforms.set.bind(world.transforms);
  world.transforms.set = (id, value) => {
    originalSet(id, value);
    // Only furniture redraws React. The cat moves every frame and draws itself.
    const renderable = world.renderables.get(id);
    if (!renderable || renderable.kind === 'cat') return;
    listeners.forEach(listener => {
      try {
        listener();
      } catch (error) {
        console.warn('Error calling forceUpdate function:', error);
      }
    });
  };
  return {
    listeners,
    stop: () => {
      world.transforms.set = originalSet;
      watched.delete(world);
    },
  };
}

/** Calls `listener` whenever something other than the cat moves. Returns the way to stop. */
export function onFurnitureMoved(world: World, listener: () => void): () => void {
  let watch = watched.get(world);
  if (!watch) {
    watch = startWatching(world);
    watched.set(world, watch);
  }
  const { listeners, stop } = watch;
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) stop();
  };
}
