import type { RefObject } from 'react';
import type { World } from '../../engine/ECS';

/** Tells the parent where the cat's head is on screen, once the drawing has a size. */
export function reportHeadPosition(
  catRef: RefObject<SVGSVGElement | null>,
  timeoutRefs: RefObject<NodeJS.Timeout[]>,
  onCatPositionUpdate?: (position: { x: number; y: number }) => void
): void {
  if (catRef.current) {
    // Use requestAnimationFrame to ensure DOM is fully settled
    const updatePosition = () => {
      if (catRef.current) {
        const catRect = catRef.current.getBoundingClientRect();
        
        // Check if the rect is valid (DOM element is actually rendered)
        if (catRect.width === 0 || catRect.height === 0) {
          // DOM not ready yet, try again after a short delay
          // Use setTimeout instead of requestAnimationFrame for test compatibility
          const timeoutId = setTimeout(() => {
            if (typeof requestAnimationFrame !== 'undefined') {
              requestAnimationFrame(updatePosition);
            } else {
              // Fallback for test environment
              setTimeout(updatePosition, 16);
            }
          }, 10);
          // Store timeout for cleanup
          if (!timeoutRefs.current) timeoutRefs.current = [];
          timeoutRefs.current.push(timeoutId);
          return;
        }
        
        // Simple approach: getBoundingClientRect already accounts for camera position
        // No camera compensation needed - the DOM position is already correct
        const headCenterX = catRect.left + catRect.width / 2;
        const headCenterY = catRect.top + catRect.height * 0.3; // 30% from top for head
        
        const position = {
          x: headCenterX,
          y: headCenterY,
        };
        onCatPositionUpdate?.(position);
      }
    };
    
    // Use requestAnimationFrame to ensure the DOM is fully rendered
    requestAnimationFrame(updatePosition);
  }
}

/** The furthest its head leans. */
export const MAX_TILT = 7;

/** How far the head leans when you pet a cheek: further out leans more. Left is negative. */
export function headTilt(side: 'left' | 'right', clickXInCatSvg: number): number {
  const MIN_TILT = 1;
  const [inner, outer] = side === 'left' ? [85, 35] : [115, 165];
  const clampedX = Math.max(Math.min(inner, outer), Math.min(Math.max(inner, outer), clickXInCatSvg));
  const tiltFactor = (clampedX - inner) / (outer - inner);
  const tiltDegrees = MIN_TILT + tiltFactor * (MAX_TILT - MIN_TILT);
  return side === 'left' ? -tiltDegrees : tiltDegrees;
}

/** Startles the cat for one rendered frame, so systems see a single-tick pulse. */
export function pulseStartle(world: World, entityId: string, isTail: boolean): void {
  const intent = world.catIntents.get(entityId) || {};
  intent.startled = true;
  if (isTail) {
    intent.alert = true;
    intent.tailFlick = true;
  }
  world.catIntents.set(entityId, intent);
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      const i2 = world.catIntents.get(entityId) || {};
      i2.startled = false;
      if (isTail) {
        i2.tailFlick = false;
        i2.alert = false;
      }
      world.catIntents.set(entityId, i2);
    });
  });
}
