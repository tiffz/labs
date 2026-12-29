/**
 * Hook for subscribing to coordinate system changes
 * 
 * This hook ensures components re-render when the coordinate system updates,
 * which is essential for consistent positioning across viewport changes.
 */

import { useSyncExternalStore } from 'react';
import { catCoordinateSystem } from '../services/CatCoordinateSystem';

const subscribe = (listener: () => void) => catCoordinateSystem.subscribe(listener);
const getVersion = () => catCoordinateSystem.getVersion();

/**
 * Hook that triggers re-renders when the coordinate system changes
 * Returns a version number that increments on each coordinate system update
 */
export function useCoordinateSystem(): number {
  return useSyncExternalStore(subscribe, getVersion, getVersion);
}
