import { always } from '@antithesishq/bombadil';
import { extract } from '@antithesishq/bombadil/browser';
import {
  defaultActions,
  noConsoleErrors,
  noHttpErrorCodes,
  noUncaughtExceptions,
  noUnhandledPromiseRejections,
} from '@antithesishq/bombadil/browser/defaults';

/**
 * Shared Bombadil UI property specification for Labs micro-apps.
 *
 * Re-exports Bombadil's default browser safety properties (HTTP errors, uncaught exceptions,
 * unhandled rejections, console errors) plus Labs-specific runtime invariants:
 *   - `noErrorBoundary`: `LabsErrorBoundary` recovery UI never triggers.
 *   - `rootNeverEmpty`: `#root` stays mounted once the document finishes loading.
 *   - `noHorizontalOverflow`: page never scrolls sideways at or above the 390px phone floor
 *     (docs/RESPONSIVE_DESIGN.md).
 *
 * Named `*.bombadil.ts` (not `*.spec.ts`) so Playwright and `check:e2e-reach` do not collect it.
 */
export {
  defaultActions,
  noConsoleErrors,
  noHttpErrorCodes,
  noUncaughtExceptions,
  noUnhandledPromiseRejections,
};

const pageComplete = extract((state) => state.document.readyState === 'complete');

const hasErrorBoundary = extract(
  (state) => state.document.querySelector('.labs-error-boundary-page') !== null,
);

const rootMountedOrAbsent = extract((state) => {
  const root = state.document.getElementById('root');
  if (!root) return true;
  return root.childElementCount > 0;
});

const viewportWidth = extract((state) => state.window.innerWidth);

const horizontalOverflowPx = extract((state) => {
  const docEl = state.document.documentElement;
  if (!docEl) return 0;
  return Math.max(0, docEl.scrollWidth - state.window.innerWidth);
});

/** Contract: LabsErrorBoundary.tsx recovery page never renders during normal interaction. */
export const noErrorBoundary = always(() => !hasErrorBoundary.current);

/** Contract: React mount root (`#root`) never collapses to empty after initial load. */
export const rootNeverEmpty = always(() => !pageComplete.current || rootMountedOrAbsent.current);

/**
 * Contract: docs/RESPONSIVE_DESIGN.md (390px floor) — no horizontal page scroll at >= 390px.
 * Allows 2px tolerance for subpixel border/scrollbar rounding across Chromium zoom/resizes.
 */
export const noHorizontalOverflow = always(
  () => viewportWidth.current < 390 || horizontalOverflowPx.current <= 2,
);
