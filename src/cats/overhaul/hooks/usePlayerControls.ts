import { useEffect } from 'react';
import type { World } from '../engine';

/** A quick tap still walks this long: it can start and end between two frames. */
const STEP_MS = 150;

/**
 * Handles keyboard input for run mode: arrow keys for movement, space for jump.
 * Uses a standalone RAF loop to continuously feed held-key state into ECS run controls,
 * ensuring the cat entity receives movement input every frame while keys are pressed.
 */
export function usePlayerControls(
  world: World,
  playerControlMode: boolean,
  resetInactivityTimer: () => void,
) {
  useEffect(() => {
    if (!playerControlMode) return;
    const held = { left: false, right: false, up: false, down: false };
    const stepUntil = { left: 0, right: 0, up: 0, down: 0 };
    const isWalking = (way: keyof typeof held) => held[way] || performance.now() < stepUntil[way];
    const onDown = (e: KeyboardEvent) => {
      const prev = { ...held };
      if (e.key === 'ArrowLeft') held.left = true;
      if (e.key === 'ArrowRight') held.right = true;
      if (e.key === 'ArrowUp') held.up = true;
      if (e.key === 'ArrowDown') held.down = true;
      if (e.code === 'Space' || e.key === ' ') {
        e.preventDefault();
        const existing = Array.from(world.renderables.entries()).find(([, r]) => r.kind === 'cat');
        const catId = existing?.[0];
        if (catId) {
          const intent = world.catIntents.get(catId) || {};
          intent.happyJump = true;
          intent.jumpType = 'powerful';
          world.catIntents.set(catId, intent);
        }
      }
      if (prev.left !== held.left || prev.right !== held.right || prev.up !== held.up || prev.down !== held.down) {
        resetInactivityTimer();
      }
      for (const way of ['left', 'right', 'up', 'down'] as const)
        if (held[way] && !prev[way]) stepUntil[way] = performance.now() + STEP_MS;
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') held.left = false;
      if (e.key === 'ArrowRight') held.right = false;
      if (e.key === 'ArrowUp') held.up = false;
      if (e.key === 'ArrowDown') held.down = false;
    };

    let raf: number | null = null;
    const step = () => {
      const dx = (isWalking('right') ? 1 : 0) - (isWalking('left') ? 1 : 0);
      const dz = (isWalking('down') ? 1 : 0) - (isWalking('up') ? 1 : 0);
      const existing = Array.from(world.renderables.entries()).find(([, r]) => r.kind === 'cat');
      const catId = existing?.[0];
      if (catId) {
        world.runControls.set(catId, { moveX: dx, moveZ: dz });
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);

    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, [playerControlMode, resetInactivityTimer, world]);
}
