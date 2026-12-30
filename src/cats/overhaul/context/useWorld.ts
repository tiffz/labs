import React, { useState, useEffect } from 'react';
import { World } from '../engine';
import { WorldContext } from './WorldContextCore';
import { onFurnitureMoved } from './furnitureListeners';

let fallbackWorld: World | null = null;

/** The world for anything drawn outside a WorldProvider, such as a component test. */
function getFallbackWorld(): World {
  fallbackWorld ??= new World();
  return fallbackWorld;
}

/**
 * Hook that provides reactive access to ECS world state.
 * Automatically triggers React re-renders when entities or their components change.
 * This is the primary way to access the world - reactivity is built-in by default.
 */
export const useWorld = (): World => {
  const world = React.useContext(WorldContext) ?? getFallbackWorld();
  const [, setUpdateCounter] = useState(0);

  useEffect(() => onFurnitureMoved(world, () => setUpdateCounter(prev => prev + 1)), [world]);

  return world;
};
