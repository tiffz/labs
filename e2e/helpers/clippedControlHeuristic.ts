/**
 * Clipped-control heuristic for Playwright smokes (docs/RESPONSIVE_DESIGN.md).
 *
 * The horizontal-scroll heuristic only sees overflow that makes the PAGE scroll. A control
 * pushed past the viewport edge inside an `overflow: hidden` / `clip` ancestor makes nothing
 * scroll, so that check passes while the control is cut off and unreachable on a phone.
 * Darbuka's edit toolbar ran 31px past its card at 390px for exactly this reason.
 *
 * Flags visible interactive elements that STRADDLE the viewport's left or right edge. Elements
 * entirely off-screen are skipped (closed off-canvas drawers), and so are elements inside a
 * container the user can scroll horizontally, or an opt-in host.
 */

export type ClippedControlHeuristicFailure = {
  ok: false;
  check: 'clipped-control';
  reason: string;
  details?: Record<string, unknown>;
};

export type ClippedControlHeuristicResult = { ok: true } | ClippedControlHeuristicFailure;

export type ClippedControlHeuristicPageOptions = {
  rootSelector: string;
  /** Regions where a control may sit across the edge (carousels, film strips). */
  allowSelectors?: string[];
  /** Max offenders to report. */
  maxReported?: number;
};

/** Self-contained for Playwright page.evaluate (no closure imports). */
export function runClippedControlHeuristicInBrowser(
  opts: ClippedControlHeuristicPageOptions,
): ClippedControlHeuristicResult {
  const maxReported = opts.maxReported ?? 8;
  const allowedSelectors = [
    '[data-labs-allow-horizontal-scroll]',
    '.labs-horizontal-scroll-host',
    ...(opts.allowSelectors ?? []),
  ];
  const root = document.querySelector(opts.rootSelector);
  if (!root) {
    return {
      ok: false,
      check: 'clipped-control',
      reason: 'root node not found',
      details: { rootSelector: opts.rootSelector },
    };
  }

  const viewportWidth = document.documentElement.clientWidth;
  const tolerance = 1;

  const isAllowed = (el: Element): boolean =>
    allowedSelectors.some((selector) => {
      try {
        return el.closest(selector) !== null;
      } catch {
        return false;
      }
    });

  /** True when an ancestor scrolls horizontally, so the user can reach the control. */
  const insideHorizontalScroller = (el: Element): boolean => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const overflowX = window.getComputedStyle(p).overflowX;
      if ((overflowX === 'auto' || overflowX === 'scroll') && p.scrollWidth > p.clientWidth + tolerance) {
        return true;
      }
    }
    return false;
  };

  const interactive = root.querySelectorAll(
    'button, a[href], input, select, textarea, [role="button"], [role="tab"], [role="menuitem"]',
  );
  const offenders: Array<{ tag: string; label: string; left: number; right: number; box: number[] }> = [];

  for (const el of interactive) {
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    const style = window.getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none') continue;
    if (el.closest('[aria-hidden="true"], [inert]')) continue;
    // sr-only inputs delegate their hit area to a styled proxy.
    if (rect.width <= 2 && rect.height <= 2) continue;
    const straddlesRight = rect.left < viewportWidth - tolerance && rect.right > viewportWidth + tolerance;
    const straddlesLeft = rect.right > tolerance && rect.left < -tolerance;
    if (!straddlesRight && !straddlesLeft) continue;
    if (isAllowed(el) || insideHorizontalScroller(el)) continue;
    offenders.push({
      tag: el.tagName.toLowerCase(),
      label:
        (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 60) ||
        `.${el.className?.toString?.().slice(0, 60) ?? ''}`,
      left: Math.round(rect.left),
      right: Math.round(rect.right),
      box: [rect.left, rect.top, rect.width, rect.height].map(Math.round),
    });
    if (offenders.length >= maxReported) break;
  }

  if (offenders.length === 0) return { ok: true };
  return {
    ok: false,
    check: 'clipped-control',
    reason: `${offenders.length}+ controls cut off at the viewport edge (${viewportWidth}px)`,
    details: { viewportWidth, offenders },
  };
}
