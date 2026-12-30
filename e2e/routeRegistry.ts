/**
 * Single source of truth for app routes used by smoke e2e, visual regression, the live-site check
 * (`e2e/live/liveSite.live.ts`, which loads every `smoke: true` route on the deployed site), and docs.
 * Update REGRESSION_WORKFLOW.md when changing coverage notes — run check:agent-docs.
 */
export type VisualViewportName = 'desktop' | 'mobile' | 'tablet';

/** Canonical viewports for visual baselines (matches docs/RESPONSIVE_DESIGN.md checkpoints). */
export const VISUAL_VIEWPORTS: Record<VisualViewportName, { width: number; height: number }> = {
  desktop: { width: 1440, height: 900 },
  mobile: { width: 390, height: 844 },
  tablet: { width: 768, height: 1024 },
};

export const DEFAULT_VISUAL_VIEWPORTS: VisualViewportName[] = ['desktop', 'mobile'];

export type RouteSpec = {
  route: string;
  title: RegExp;
  visibleSelector: string;
  /** Spec that boots this route instead of app-shells.spec.ts, when it needs its own browser. */
  ownBootSpec?: string;
  /** Included in e2e/smoke app-shells.spec.ts */
  smoke: boolean;
  /** Included in e2e/visual/apps.visual.spec.ts */
  visual: boolean;
  /** Baseline snapshot id (e.g. `cats-desktop.png` → `cats`) */
  visualId?: string;
  /** Wait selector for visual regression; defaults to `visibleSelector` */
  visualReadySelector?: string;
  /** Title matcher for visual tests when smoke title is too strict */
  visualTitle?: RegExp;
  /** Optional visibility timeout for smoke shell boot (default: `expect.timeout` in playwright.config.ts). */
  smokeVisibleTimeoutMs?: number;
  /** Optional visibility timeout for visual regression (default: 5 s in visualTestUtils.ts). */
  visualVisibleTimeoutMs?: number;
  /** Viewports to capture (default desktop + mobile; add tablet for layout-sensitive shells). */
  visualViewports?: VisualViewportName[];
  /** CSS selectors masked in screenshots (genuinely dynamic regions, e.g. WebGL canvases). */
  visualMaskSelectors?: string[];
  notes?: string;
};

export const APP_ROUTE_REGISTRY: RouteSpec[] = [
  {
    route: '/',
    title: /Tiff Zhang Labs/i,
    visibleSelector: '.container',
    smoke: true,
    visual: true,
    visualId: 'home',
  },
  {
    route: '/cats/',
    title: /Cat Clicker/i,
    visibleSelector: '#root',
    smoke: true,
    visual: true,
    visualId: 'cats',
    visualReadySelector: '.world-viewport-container',
  },
  {
    route: '/cats/overhaul/',
    title: /Cat Clicker/i,
    visibleSelector: '.world-viewport-container',
    smoke: true,
    // Shelved (src/cats/overhaul/STATUS.md): no comparison pictures until the owner brings it back.
    visual: false,
  },
  {
    route: '/chords/',
    title: /Chord Progression Generator/i,
    visibleSelector: '#root',
    smoke: true,
    visual: true,
    visualId: 'chords',
  },
  {
    route: '/corp/',
    title: /Corporate Ladder/i,
    visibleSelector: '.wf',
    smoke: true,
    visual: true,
    visualId: 'corp',
    // The game has drawn its first floor. The seeded Math.random makes it the same floor every time.
    visualReadySelector: '.wf[data-turn="0"]',
    notes: 'full-screen canvas game',
  },
  {
    route: '/count/',
    title: /Count Me In/i,
    visibleSelector: '#root',
    smoke: true,
    visual: true,
    visualId: 'count',
  },
  {
    route: '/drums/',
    title: /Darbuka Rhythm Trainer/i,
    visibleSelector: '#root',
    smoke: true,
    visual: true,
    visualId: 'drums',
  },
  {
    route: '/encore/',
    title: /Encore - Tiff Zhang Labs/i,
    visibleSelector: '#root',
    smoke: true,
    visual: true,
    visualId: 'encore',
    visualTitle: /Encore|Tiff Zhang Labs/i,
  },
  {
    route: '/forms/',
    title: /Form Intersections/i,
    visibleSelector: '#root',
    smoke: true,
    visual: true,
    visualId: 'forms',
  },
  {
    route: '/melodia/',
    title: /Melodia Online/i,
    visibleSelector: '#root',
    smoke: true,
    visual: true,
    visualId: 'melodia',
  },
  {
    route: '/maqam/',
    title: /Maqam Playground/i,
    visibleSelector: '#main',
    smoke: true,
    // Visual baselines come later: the staves are VexFlow SVG whose glyph
    // metrics settle only once Bravura loads, and baselines must be captured on
    // Linux CI (skill labs-visual-regression). Smoke covers the shell today.
    visual: false,
    notes: 'In development; quarter-tone retuning playground.',
  },
  {
    route: '/midi/',
    title: /Midi Scratchpad/i,
    visibleSelector: '#main',
    smoke: true,
    visual: true,
    visualId: 'midi',
  },
  {
    route: '/pitch/',
    title: /Find Your Pitch|Tiff Zhang Labs/i,
    visibleSelector: '#root',
    smoke: true,
    visual: true,
    visualId: 'pitch',
  },
  {
    route: '/scales/',
    title: /Learn Your Scales/i,
    visibleSelector: '#root',
    smoke: true,
    visual: true,
    visualId: 'scales',
  },
  {
    route: '/stanza/',
    title: /Stanza · Tiff Zhang Labs/i,
    visibleSelector: '#root',
    smoke: true,
    visual: true,
    visualId: 'stanza',
    visualViewports: ['desktop', 'tablet', 'mobile'],
    notes: 'empty library shell; layout e2e separate',
  },
  {
    route: '/story/',
    title: /Save the Cat/i,
    visibleSelector: '#root',
    smoke: true,
    visual: true,
    visualId: 'story',
  },
  {
    route: '/sight/',
    title: /Color Sight Trainer/i,
    visibleSelector: '#root',
    smoke: true,
    visual: true,
    visualId: 'sight',
  },
  {
    route: '/agility/',
    title: /Vocal Agility Trainer/i,
    visibleSelector: '#root',
    smoke: true,
    visual: true,
    visualId: 'agility',
  },
  {
    route: '/gesture/',
    title: /The Gesture Room/i,
    visibleSelector: '#root',
    smoke: true,
    visual: true,
    visualId: 'gesture',
    visualViewports: ['desktop', 'tablet', 'mobile'],
    notes: 'empty home (upload-first state)',
  },
  {
    route: '/zinebox/',
    title: /Zine Box/i,
    visibleSelector: 'button:has-text("Upload zines")',
    smoke: true,
    visual: true,
    visualId: 'zinebox',
    visualViewports: ['desktop', 'tablet', 'mobile'],
    notes: 'empty library state',
  },
  {
    route: '/lyrefly/',
    title: /Lyrefly/i,
    visibleSelector: '[data-testid="lyrefly-showcase"]',
    smoke: true,
    visual: false,
    notes: 'smoke shell',
  },
  {
    route: '/palette/',
    title: /Palette Generator/i,
    visibleSelector: '[data-testid="palettegen-app"]',
    smoke: true,
    // Visual baseline lives on the deterministic `/palette/?colors=...` route
    // (visualId 'palette-colors'). The bare `/palette/` landing generates a random
    // palette on every load (swatches, hex labels, balanced-mix counts), so a
    // pixel baseline here can never be stable — it was the nightly's recurring
    // visual flake. Keep it as a smoke (shell renders) only.
    visual: false,
    notes: 'random landing — smoke only; deterministic visual is palette-colors',
  },
  {
    route: '/scrapboard/',
    title: /Scrapboard/i,
    visibleSelector: '[data-testid="scrapboard-app"]',
    smoke: true,
    visual: true,
    visualId: 'scrapboard',
    notes: 'comic panel mockups',
  },
  {
    route: '/lyrefly/?e2eSeed=1',
    title: /Lyrefly/i,
    visibleSelector: '[data-testid="lyrefly-showcase"]',
    smoke: false,
    visual: true,
    visualId: 'lyrefly-gallery',
    notes: 'Gallery shelf with e2e seed',
  },
  {
    route: '/lyrefly/?e2eSeed=1#/project/e2e00000-0000-4000-8000-00000e2e0001/profile',
    title: /Lyrefly/i,
    visibleSelector: '[data-testid="lyrefly-comic-profile"]',
    smoke: false,
    visual: true,
    visualId: 'lyrefly-profile',
    visualReadySelector: '[data-testid="lyrefly-comic-profile"]',
    visualVisibleTimeoutMs: 15_000,
    notes: 'Comic profile with seeded pages and version',
  },
  {
    route: '/lyrefly/?e2eSeed=1#/project/e2e00000-0000-4000-8000-00000e2e0001/art',
    title: /Lyrefly/i,
    visibleSelector: '[data-testid="lyrefly-art-stage"]',
    smoke: false,
    visual: true,
    visualId: 'lyrefly-draw',
    visualReadySelector: '[data-testid="lyrefly-art-page-grid"]',
    visualVisibleTimeoutMs: 15_000,
    notes: 'Draw stage with version strip and page grid',
  },
  {
    route: '/muscle/',
    title: /Muscle Memory/i,
    visibleSelector: '[data-testid="muscle-app"]',
    // WebGL scene + GLB streaming is CPU-heavy under CI's software renderer
    // (swiftshader); give the shell-visible wait extra headroom so the
    // responsive/smoke scans run after it settles, not against it.
    smokeVisibleTimeoutMs: 35_000,
    ownBootSpec: 'e2e/smoke/muscle-boot.spec.ts',
    smoke: true,
    visual: false,
    notes: 'WIP — shell + study journey smokes; visual via seeded muscle row below',
  },
  // Muscle stays visual: false — even with the WebGL canvas masked, streaming
  // model loads keep the page from reaching a stable screenshot. Revisit once
  // the shell exposes a deterministic "models loaded" idle state.
  {
    route: '/gesture/?e2eSeed=1',
    title: /The Gesture Room/i,
    visibleSelector: '#root',
    smoke: false,
    visual: true,
    visualId: 'gesture-seeded',
    visualVisibleTimeoutMs: 15_000,
    visualViewports: ['desktop', 'tablet', 'mobile'],
    notes: 'Seeded home with collections and preview strips',
  },
  {
    route: '/zinebox/?e2eSeed=1',
    title: /Zine Box/i,
    visibleSelector: '[data-testid="zinebox-library"]',
    smoke: false,
    visual: true,
    visualId: 'zinebox-library',
    visualVisibleTimeoutMs: 15_000,
    visualViewports: ['desktop', 'tablet', 'mobile'],
    notes: 'Seeded library with covers',
  },
  {
    route: '/palette/?colors=ff0000,00ff00,0000ff',
    title: /Palette Generator/i,
    visibleSelector: '[data-testid="palettegen-app"]',
    smoke: false,
    visual: true,
    visualId: 'palette-colors',
    notes: 'Palette hydrated from URL colors',
  },
  {
    route: '/encore/#/library',
    title: /Encore/i,
    visibleSelector: '#root',
    smoke: false,
    visual: true,
    visualId: 'encore-library',
    visualVisibleTimeoutMs: 15_000,
    visualViewports: ['desktop', 'tablet', 'mobile'],
    notes: 'Library screen after access gate (prepare hook dismisses gate)',
  },
  {
    route: '/ui/',
    title: /UI Catalog/i,
    visibleSelector: '#root',
    smoke: true,
    visual: true,
    visualId: 'ui',
  },
  {
    route: '/words/',
    title: /Words in Rhythm/i,
    visibleSelector: '#root',
    // Nothing renders until a 3.6 MB dictionary loads, which outlasts the default 5 s on a busy machine.
    smokeVisibleTimeoutMs: 15_000,
    smoke: true,
    visual: true,
    visualId: 'words',
  },
  {
    route: '/zines/',
    title: /Zine Studio/i,
    visibleSelector: '#root',
    smoke: true,
    visual: true,
    visualId: 'zines',
  },
  {
    route: '/drums/universal_tom/',
    title: /Universal Tom Importer/i,
    visibleSelector: '#root',
    smoke: true,
    visual: true,
    visualId: 'universal-tom',
  },
];

export const SMOKE_ROUTE_SPECS = APP_ROUTE_REGISTRY.filter((r) => r.smoke);

/** Shape consumed by e2e/visual/apps.visual.spec.ts */
export type VisualRouteFromRegistry = {
  id: string;
  route: string;
  title: RegExp;
  readySelector: string;
  visibleTimeoutMs?: number;
  viewports: VisualViewportName[];
  maskSelectors?: string[];
};

export const VISUAL_ROUTE_SPECS: VisualRouteFromRegistry[] = APP_ROUTE_REGISTRY.filter(
  (r) => r.visual,
).map((r) => ({
  id: r.visualId ?? (r.route.replace(/\//g, '-').replace(/^-|-$/g, '') || 'home'),
  route: r.route,
  title: r.visualTitle ?? r.title,
  readySelector: r.visualReadySelector ?? r.visibleSelector,
  visibleTimeoutMs: r.visualVisibleTimeoutMs,
  viewports: r.visualViewports ?? DEFAULT_VISUAL_VIEWPORTS,
  maskSelectors: r.visualMaskSelectors,
}));

/** App directory owning a route (first path segment; homepage → labsHome). */
export function appForRoute(route: string): string {
  const seg = route.replace(/^\//, '').split(/[/?#]/)[0] ?? '';
  return seg === '' ? 'labsHome' : seg;
}
