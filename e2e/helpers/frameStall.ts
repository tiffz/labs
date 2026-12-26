import type { Page } from '@playwright/test';

/** A healthy page draws a frame in well under a second, even on CI. */
const NO_FRAME_MS = 3_000;
/** Longer than the page's own wait, so a page that answers always answers first. */
const NO_ANSWER_MS = NO_FRAME_MS + 1_000;

/**
 * After a failure, ask the page for one frame. CI's browser can stop drawing for 15 s or more, and
 * then whichever test is running fails at whatever it was waiting for. Three such stalls were filed
 * as three unrelated failures (docs/ci-failures/browser-stops-drawing-frames.json).
 *
 * Each answer means something else. A page that answers but draws nothing points at the browser. A
 * page that does not answer has a busy main thread, which may be the app's own work. A test that
 * replaced requestAnimationFrame says nothing about frames. Only a stall still going on when the
 * test failed shows up here.
 */
export async function reportFrameStall(page: Page): Promise<void> {
  if (page.isClosed()) return;
  const asked = page
    .evaluate((ms) => {
      // The browser's own function prints as native code; one a test wrote prints its source.
      if (
        !Function.prototype.toString
          .call(requestAnimationFrame)
          .includes('[native code]')
      )
        return 'replaced' as const;
      return new Promise<'drew' | 'no frame'>((resolve) => {
        requestAnimationFrame(() => resolve('drew'));
        setTimeout(() => resolve('no frame'), ms);
      });
    }, NO_FRAME_MS)
    // The page went away or was navigating, which says nothing about frames.
    .catch(() => 'gone' as const);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const silence = new Promise<'no answer'>((resolve) => {
    timer = setTimeout(() => resolve('no answer'), NO_ANSWER_MS);
  });
  const seen = await Promise.race([asked, silence]);
  clearTimeout(timer);
  if (seen === 'no frame') {
    throw new Error(
      `The browser drew no frame for ${NO_FRAME_MS / 1000} s after this failure, though the page answered. The error above may be the stall and not the app.`
    );
  }
  if (seen === 'no answer') {
    throw new Error(
      `The page did not answer for ${NO_ANSWER_MS / 1000} s after this failure: its main thread was busy, with the app's work or the browser's. The error above may be a symptom of that.`
    );
  }
}
