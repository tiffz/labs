/**
 * The phone floor for every app at 390px (docs/RESPONSIVE_DESIGN.md), on its first screen and on
 * every screen the registry can fill with sample data. New routes inherit it for free.
 *
 * - No page-level horizontal scroll, no control cut off at the edge, no touch target under 24px.
 * - No serious accessibility fault, and no more text under 12px, beyond what
 *   `phoneFloorBaseline.json` records. Those numbers only go down: fix some, then lower them with
 *   `LABS_UPDATE_PHONE_BASELINE=1 npm run test:e2e -- responsive-all-apps --workers=1`.
 * - No arrow, number, font or row height out of line, on the phone or at 1280px
 *   (docs/RESPONSIVE_DESIGN.md § Polish). No app has any, so there is no baseline.
 *
 * All of it runs on one page load per screen. Per-app layout-heuristics specs add app-specific
 * checks on top.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect } from '../labsTest';
import { APP_ROUTE_REGISTRY, VISUAL_VIEWPORTS } from '../routeRegistry';
import { runAxeAudit } from '../helpers/axeAudit';
import { enterEncoreApp } from '../helpers/enterEncoreApp';
import { seedRandomInBrowser } from '../helpers/seededRandom';
import { smallTextShareInBrowser } from '../helpers/smallText';
import { runHorizontalScrollHeuristicInBrowser } from '../helpers/horizontalScrollHeuristic';
import { runTouchTargetHeuristicInBrowser } from '../helpers/touchTargetHeuristic';
import { runPolishHeuristicInBrowser } from '../helpers/polishHeuristic';
import { runClippedControlHeuristicInBrowser } from '../helpers/clippedControlHeuristic';

type PhoneBaseline = {
  /** Elements that break each axe rule. A rule not listed has none. */
  a11y?: Record<string, number>;
  /** Share of the page's words set under 12px, in percent. */
  smallText?: number;
};

const BASELINE_PATH = fileURLToPath(new URL('./phoneFloorBaseline.json', import.meta.url));
const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as Record<string, PhoneBaseline>;
const UPDATE = process.env.LABS_UPDATE_PHONE_BASELINE === '1';

/** Report both kinds of fault, not only the first. */
const softly = expect.configure({ soft: true });

/** Room for a few new words. */
const SMALL_TEXT_SLACK = 3;

type RouteOverride = {
  /** Regions allowed to scroll horizontally (carousels, notation, tab strips). */
  allowHorizontalScrollSelectors?: string[];
  /** Regions exempt from the 24px touch-target floor (documented reason required). */
  allowSmallTargetSelectors?: string[];
  /** Skip entirely, with the reason shown in the report. */
  skip?: string;
};

/**
 * Keep this list short — every entry is debt. Prefer fixing the layout or
 * tagging the element with `data-labs-allow-horizontal-scroll` /
 * `data-labs-allow-small-touch-target` at the source with a comment.
 */
const ROUTE_OVERRIDES: Record<string, RouteOverride> = {
  // Muscle's WebGL scene monopolizes the main thread under CI's software
  // renderer, and the touch-target heuristic (which enumerates every
  // interactive element and forces layout across the large browse DOM) starves
  // there — timing out even at a 65s budget while passing in <1s on hardware
  // GPUs. Its responsive scroll/contrast floor is covered reliably by
  // e2e/smoke/layout-heuristics-muscle.spec.ts (which omits the touch-target
  // scan for the same reason). Follow-up: add a touch-target check scoped to
  // `.muscle-canvas-view-controls` there so that coverage is not lost.
  // (`heavy-page-ci-flake` — see docs/FLAKY_TEST_REGISTRY.md.)
  '/muscle/': { skip: 'WebGL main-thread contention starves the touch-target scan under CI; scroll/contrast covered by layout-heuristics-muscle.spec.ts' },
};

// Coarse pointer so `@media (pointer: coarse)` ergonomics rules apply, like a real phone.
test.use({ hasTouch: true });

test.describe('Responsive floor: 390px, all app routes', () => {
  for (const { route, visibleSelector, smokeVisibleTimeoutMs } of APP_ROUTE_REGISTRY) {
    const override = ROUTE_OVERRIDES[route] ?? {};
    test(`mobile floor ${route}`, async ({ page }) => {
      test.skip(Boolean(override.skip), override.skip);
      if (smokeVisibleTimeoutMs) {
        test.setTimeout(smokeVisibleTimeoutMs + 30_000);
      }
      await page.setViewportSize(VISUAL_VIEWPORTS.mobile);
      // Some apps open on random content: Words and Chords from Math.random, Palette from the clock.
      await page.addInitScript(seedRandomInBrowser);
      if (route === '/palette/') await page.clock.setFixedTime('2026-01-15T12:00:00Z');
      // Encore asks how to sign in before it shows any other screen.
      if (route.startsWith('/encore/#')) await enterEncoreApp(page);
      await page.goto(route);
      await expect(page.locator(visibleSelector)).toBeVisible(
        smokeVisibleTimeoutMs ? { timeout: smokeVisibleTimeoutMs } : undefined,
      );
      // Scan the finished page. One still loading its lazy parts has few words and hides faults, and
      // a scan that competes with heavy boot work times out on a runner without a graphics card
      // (`heavy-page-ci-flake`). Best effort: a page that never goes quiet is scanned as it is.
      await page.waitForLoadState('networkidle', { timeout: 8_000 }).catch(() => {});
      // Then let post-boot layout (fonts, async panels) settle one frame.
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));

      const scroll = await page.evaluate(runHorizontalScrollHeuristicInBrowser, {
        rootSelector: 'body',
        allowHorizontalScrollSelectors: override.allowHorizontalScrollSelectors ?? [],
      });
      expect(scroll.ok, scroll.ok ? '' : `horizontal scroll on ${route}: ${JSON.stringify(scroll)}`).toBe(
        true,
      );

      // A control past the edge inside an overflow-hidden ancestor makes nothing scroll, so the
      // scroll check above cannot see it.
      const clipped = await page.evaluate(runClippedControlHeuristicInBrowser, {
        rootSelector: 'body',
        allowSelectors: override.allowHorizontalScrollSelectors ?? [],
      });
      expect(
        clipped.ok,
        clipped.ok ? '' : `controls cut off on ${route}: ${JSON.stringify(clipped)}`,
      ).toBe(true);

      const touch = await page.evaluate(runTouchTargetHeuristicInBrowser, {
        rootSelector: 'body',
        allowSmallTargetSelectors: override.allowSmallTargetSelectors ?? [],
      });
      expect(touch.ok, touch.ok ? '' : `touch targets on ${route}: ${JSON.stringify(touch)}`).toBe(
        true,
      );

      if (UPDATE) {
        const a11y = await runAxeAudit(page);
        const smallText = await page.evaluate(smallTextShareInBrowser);
        baseline[route] = {
          ...(a11y.length > 0 && { a11y: Object.fromEntries(a11y.map(({ rule, count }) => [rule, count])) }),
          ...(smallText > 0 && { smallText }),
        };
        writeFileSync(BASELINE_PATH, `${JSON.stringify(baseline, null, 2)}\n`);
        return;
      }
      const known = baseline[route] ?? {};
      await softly
        .poll(
          async () =>
            (await runAxeAudit(page)).filter(({ rule, count }) => count > (known.a11y?.[rule] ?? 0)),
          { message: `new accessibility faults on ${route}` },
        )
        .toEqual([]);
      await softly
        .poll(() => page.evaluate(smallTextShareInBrowser), {
          message: `percent of the words on ${route} set under 12px`,
        })
        .toBeLessThanOrEqual((known.smallText ?? 0) + SMALL_TEXT_SLACK);
      await softly
        .poll(() => page.evaluate(runPolishHeuristicInBrowser), {
          message: `details out of line on ${route}`,
        })
        .toEqual([]);
      await page.setViewportSize({ width: 1280, height: 900 });
      await softly
        .poll(() => page.evaluate(runPolishHeuristicInBrowser), {
          message: `details out of line on ${route} at 1280px`,
        })
        .toEqual([]);
    });
  }
});
