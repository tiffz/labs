import { useEffect, useRef } from 'react';

const OWNS_SPACE = 'button, select, summary, [role="button"], [role="radio"]';

/**
 * Space starts and stops the metronome, except on a control the user reached with Tab: there Space
 * presses that control. A mouse click also leaves focus on the button, but the clicker still
 * expects Space to play, so how focus got there decides.
 */
export function useSpacebarPlayback(togglePlay: () => void) {
  const tabbing = useRef(false);

  useEffect(() => {
    const handlePointerDown = () => {
      tabbing.current = false;
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Tab') tabbing.current = true;
      if (e.code !== 'Space') return;
      const target = e.target instanceof Element ? e.target : null;
      if (target?.matches('input, textarea')) return;
      if (tabbing.current && target?.closest(OWNS_SPACE)) return;
      e.preventDefault();
      togglePlay();
    };
    // Capture: a popover may stop these events before they reach the window.
    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [togglePlay]);
}
