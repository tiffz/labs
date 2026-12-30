import { useEffect, useState } from 'react';
import type { World } from '../engine/ECS';

type Position = { x: number; y: number; z: number };

/**
 * The cat's place in the world, for centering and debug snapshots. About 5 updates a second, so the
 * whole App does not redraw every frame. The smooth camera in World2D reads the world directly.
 */
export function useThrottledCatPosition(world: World, start: Position): Position {
  const [ecsCatWorldPosition, setEcsCatWorldPosition] = useState<Position>(start);
  useEffect(() => {
    let lastUpdate = 0;
    const THROTTLE_MS = 200;
    const onTick = () => {
      const now = performance.now();
      if (now - lastUpdate < THROTTLE_MS) return;
      lastUpdate = now;
      try {
        const existing = Array.from(world.renderables.entries()).find(([, r]) => r.kind === 'cat');
        const catId = existing?.[0];
        if (!catId) return;
        const t = world.transforms.get(catId);
        if (!t) return;
        setEcsCatWorldPosition(prev => (prev.x !== t.x || prev.y !== t.y || prev.z !== t.z) ? { x: t.x, y: t.y, z: t.z } : prev);
      } catch {/* ignore in tests */}
    };
    window.addEventListener('world-tick', onTick);
    return () => window.removeEventListener('world-tick', onTick);
  }, [world]);
  return ecsCatWorldPosition;
}
