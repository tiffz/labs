/** Longest wait for a frame. Two frames at 20 fps, and far below what anyone would call stuck. */
const NO_FRAME_MS = 100;

/**
 * Wait until the browser has painted, so a progress bar shows before heavy work blocks the page.
 *
 * Use this, never `requestAnimationFrame` in a promise: a hidden tab fires no frames, so an export
 * or a save that waits for one stops until someone comes back.
 */
export function afterPaint(): Promise<void> {
  return new Promise((resolve) => {
    if (document.hidden) {
      setTimeout(resolve, 0);
      return;
    }
    const fallback = setTimeout(() => {
      cancelAnimationFrame(frame);
      resolve();
    }, NO_FRAME_MS);
    // eslint-disable-next-line labs-effects/no-frame-in-promise -- the fallback above ends the wait
    const frame = requestAnimationFrame(() => {
      clearTimeout(fallback);
      // A frame's callbacks run before its paint; a timer runs after.
      setTimeout(resolve, 0);
    });
  });
}
