# E2e smoke conventions (Labs)

How to add Playwright smokes that catch shell wiring and **obvious-bad** UX regressions Vitest misses.

Registry: [`e2e/routeRegistry.ts`](../e2e/routeRegistry.ts) — update when adding app boot smokes.

## No request leaves the machine

Every spec imports `test` and `expect` from [`e2e/labsTest.ts`](../e2e/labsTest.ts), never from
`@playwright/test`. Its auto fixture aborts any request to a host other than this machine, so a
test cannot race a real service. Stub a host you need with `page.route(...)` + `fulfill`; page
routes run before the block. A catch-all stub ends in `route.fallback()`, never `route.continue()`,
which would send the request past the block. Blocked hosts show up as a `blocked-external-hosts`
annotation in the report. [`src/shared/e2eNetworkIsolation.test.ts`](../src/shared/e2eNetworkIsolation.test.ts)
enforces the import and the `fallback`.

## `goto` waits for the app

In a Labs spec, `page.goto` and `page.reload` return once the app has drawn something in `#root`, or
fail after 15 s and say so ([`e2e/helpers/appReady.ts`](../e2e/helpers/appReady.ts)). That first
render can be a loading screen, so still wait for the element you need. To check the page before the
app draws, pass `waitUntil`. Two cases get no wait: a page you open with `context.newPage()`, and one
with no `#root`, such as the home page.

## Read a list in one step

A locator's `evaluateAll` finds the elements first and reads them second. If the app replaces one in
between, the test reads a removed element: no colour, no size. When the app may still redraw, find and
read inside one `page.evaluate` with `querySelectorAll`. On a page that redraws nonstop, `evaluateAll`
read removed elements 300 times in 300, and one `page.evaluate` never did. Example:
`stripeColours` in [`palette-image-sampling.spec.ts`](../e2e/smoke/palette-image-sampling.spec.ts).

## When to add a smoke

| Change                                            | Smoke                                                        |
| ------------------------------------------------- | ------------------------------------------------------------ |
| New micro-app / `index.html`                      | Row in `routeRegistry.ts` + `app-shells.spec.ts` picks it up |
| Hash route + providers (Encore library/practice)  | Dedicated spec (see `encore-performance-routes.spec.ts`)     |
| Async UI invariant (N thumbnails, no empty flash) | App-specific spec + dev fixture                              |
| Shared playback / portaled picker                 | `e2e/playback-ui-regressions.spec.ts`                        |

## App-specific smoke template

1. **Fixture** — dev-only seed (`?e2eSeed=1` + `src/<app>/e2e/*Seed.ts`) or route stubs for external URLs.
2. **Spec** — `e2e/smoke/<app>-<surface>.spec.ts`; assert user-visible invariants (not implementation).
3. **Registry note** — comment in `routeRegistry.ts` or app `AGENTS.md` Tests section.
4. **Presubmit** runs the browser tests your change can reach. CI does the same, and runs them all for cross-app changes.

### Example: Gesture preview strip

- Fixture: `src/gesture/e2e/gestureE2eSeed.ts`, `?e2eSeed=1` gate in `App.tsx`
- Spec: `e2e/smoke/gesture-preview-strip.spec.ts` — Collections 2-up compact manage + Practice 2-up visible thumbs, **https-only `src`**, no `blob: ERR_FILE_NOT_FOUND` console errors
- Stubs: `e2e/helpers/gesturePreviewFixtures.ts` — 1×1 PNG for Drive thumbnail URLs
- Playbook: [`docs/GESTURE_MEDIA_STABILITY.md`](GESTURE_MEDIA_STABILITY.md) — invariant map + when to extend tests/audits

### Example: Encore practice resource DnD

- Helper: `e2e/helpers/encorePracticeResourceDnD.ts` — pointer mouse drag (not HTML5 `dragTo`) for dnd-kit
- Spec: `e2e/smoke/encore-practice-resource-dnd.spec.ts` — paste YouTube link under Listen, drag chip to Play
- Drop targets: `data-testid="encore-practice-section-drop-<slot>"` on `PracticeResourceSectionDropZone`
- Rule: `.agents/rules/encore.md`

### Example: Encore guest share preview (P0)

- Helper: `e2e/helpers/encoreGuestShare.ts` — fixture snapshot JSON; stubs dev proxy + BFF; aborts direct `googleapis.com/drive` `alt=media`
- Spec: `e2e/smoke/encore-guest-share.spec.ts` — `#/share/<fileId>` renders repertoire; asserts zero direct Google Drive fetches
- CUJ: `src/encore/CUJs.md` CUJ-006

### Example: Zine Box library chrome before navigation

- Helper: `e2e/helpers/zineboxLibrary.ts` → `expectZineboxLibraryChrome`
- Spec: `e2e/smoke/zinebox-library.spec.ts` — assert upload UI on `#/library`, then separate test for Random → `#/read/`
- Catches smokes that click navigation actions before library header controls are visible

### Example: Zine Box Drive folder import

- Stubs: `e2e/helpers/zineboxDriveImport.ts` — Google session + minimal Drive folder/PDF mock
- Spec: `e2e/smoke/zinebox-drive-import.spec.ts` — Review import → blocking job progressbar (`getByRole('progressbar', { name: /Importing/i })`) → success notice
- Scoped map: `zinebox` entry in `scripts/run-scoped-e2e.mjs`

### Example: Stanza library chrome

- Helper: `e2e/helpers/stanzaLibrary.ts` → `expectStanzaLibraryChrome`
- Spec: `e2e/smoke/stanza-library.spec.ts` — landing hero + account menu before viewer navigation
- Layout heuristics: `e2e/smoke/layout-heuristics-stanza.spec.ts` — same helper in `beforeEach` before padding/contrast evaluate (avoids CI race on `h1`/`h2`)

### Example: Gesture upload offline resume

- Fixture: `src/gesture/e2e/gestureE2eSeed.ts` → `seedGestureE2eInterruptedUpload`, `?e2eInterruptedUpload=1` gate in `App.tsx`
- Spec: `e2e/smoke/gesture-upload-offline-resume.spec.ts` — interrupted banner → offline stalls → online completes
- Stubs: `e2e/helpers/gestureUploadOfflineResume.ts` — persisted Google session + minimal Drive API mock

### Example: Muscle Memory shell

- Fixture: `src/muscle/e2e/muscleE2eSeed.ts`, `?e2eSeed=1` gate for Active Reps smoke
- Specs: `e2e/smoke/muscle-shell.spec.ts`, `muscle-study-journey.spec.ts`
- Scoped map: `muscle` entry in `scripts/run-scoped-e2e.mjs`
- Manual QA: `src/muscle/CUJs.md` § Manual checks
- **Removed (low ROI):** the WebGL orbit frame-budget smoke and the full-body `missingRequiredBones` audit. Frame-time on headless software-WebGL measured the runner GPU, not the app; required-bone completeness duplicated `src/muscle/anatomy/fullBodyRuntimeInventory.test.ts` + `npm run muscle:audit-export`. CI guards the actionable causes deterministically (`muscleAssetPerfBudget.test.ts`, `canvasPerfGuardrails.test.ts`).

### Example: Layout heuristics (padding + contrast)

- Core math: `src/shared/test/layoutHeuristicsCore.ts` (Vitest)
- Browser check: `e2e/helpers/layoutHeuristics.ts` → `runLayoutHeuristicsInBrowser`
- **DOM text audit:** `e2e/helpers/contrastAudit.ts` → `runContrastAuditInBrowser` (all visible text under a root)
- Specs: `e2e/smoke/layout-heuristics-gesture.spec.ts`, `layout-heuristics-encore.spec.ts`, `layout-heuristics-sight.spec.ts`
- Token pairs: `src/shared/test/contrastAuditCore.test.ts`; add a new theme's text and background pairs there
- Add one when a dark shell can hold dark text (or the reverse), or a person reports text they cannot read. Drive the page into its worst state (error, empty, footer hint) before the audit
- Limits: it reads solid `color` and `background-color` only, so not gradients, photos or colour swatches, and it skips `aria-hidden` nodes
- Catches `ux-spec-violation`: content flush to container edges, muted text below WCAG 4.5:1

### Example: Horizontal scroll guard

- Core math: `src/shared/test/horizontalScrollHeuristicCore.ts` (Vitest)
- Browser check: `e2e/helpers/horizontalScrollHeuristic.ts` → `runHorizontalScrollHeuristicInBrowser`
- Specs: extend `layout-heuristics-encore.spec.ts` (Originals song dashboard + `main#main`)
- Agent rule: `.agents/rules/ui.md` — fix page/panel horizontal scroll on sight; use `data-labs-allow-horizontal-scroll` only for intentional wide regions (tables, notation strips)

### Example: Interaction latency (CUJ step)

- CUJ doc: `src/<app>/CUJs.md` — steps + budgets
- Helper: `e2e/helpers/interactionLatency.ts` + `src/shared/test/interactionLatencyCore.ts`
- Specs:
  - `e2e/smoke/gesture-practice-interaction.spec.ts` — Gesture Practice session controls
  - `e2e/smoke/sight-practice-interaction.spec.ts` — Sight practice tap + footer layout
  - `e2e/smoke/encore-library-interaction.spec.ts` — Encore Library → Practice tab
- Skill: `labs-performance`
- Command: `npm run test:e2e:interaction`
- **Budgets are advisory.** Use `measureClickUntil(page, target, until)` where `until()` holds the
  **functional** assertion (the blocking gate — the control did the thing), then
  `reportInteractionLatency(ms, BUDGET, label)` which **warns** when over budget but never fails.
  Millisecond budgets on shared CI runners are noisy; a real multi-second regression shows as a
  `[interaction-latency]` warning in logs. Do **not** add `expect(ms).toBeLessThanOrEqual(...)` —
  that reintroduces the flake. See `docs/TEST_STRATEGY.md` § Low-ROI test removal (principle 5).

## Dev seed contract

```typescript
// main.tsx or App.tsx — only if LABS_E2E_HOOKS_COMPILED_IN
installE2eSeedHook(); // window.__<app>E2eSeed...

// App.tsx — block shell until seed completes when ?e2eSeed=1
```

Gate every hook on `LABS_E2E_HOOKS_COMPILED_IN` ([`labsE2eHooks.ts`](../src/shared/test/labsE2eHooks.ts)),
not on `import.meta.env.DEV`: CI's smokes run on a production build made with the hooks, where `DEV` is
false. The build that deploys has no hooks, and `check-prod-build-mode.mjs` fails if one gets in. Add a new
hook's name to `E2E_HOOK_MARKERS` there.

## CI

- CI's smoke legs run on a production build with the seed hooks. Try it: `npm run test:e2e:prod`. A
  dev-server endpoint (`/__debug_*`) does not exist there, so stub it.
- A test that reads the console needs `{ tag: '@dev-server' }` after its title. React prints most
  warnings only in development, so on the built site the test cannot fail for one. `e2e (visual)` runs
  the tagged tests on the dev server too: `npm run test:e2e:dev-server`. To test for a crash, listen
  for `pageerror`, which works on both and needs no tag.
- Full suite: `npm run test:e2e:smoke` on shared/cross-app changes.
- New or changed specs run once late, then up to 10 times on the PR (`e2e (repeat)`,
  [`FLAKY_TESTS.md`](FLAKY_TESTS.md#tests-that-race-the-app)). Presubmit runs them late too. By hand:
  `LABS_E2E_LATE_MS=1000 npx playwright test --project=e2e <spec>`.
- App-scoped PRs: `node scripts/run-scoped-e2e.mjs` (see [`CI_PATH_SCOPING.md`](CI_PATH_SCOPING.md)).

### WebGL pixel checks: verify on CI's renderer

Local e2e on a Mac renders WebGL on the GPU; CI renders it in software. A pixel assertion can pass
on one and fail on the other, so run it with `LABS_E2E_SOFTWARE_GL=1` before pushing.
`forms-intersection-lines.spec.ts` passed on the GPU and failed every seed in CI. The cause was
not the scene: a DOM button over the canvas changed colour when clicked, and a canvas screenshot
includes overlays. Pass every overlay to `screenshot({ mask })` so only the 3D scene can differ.

## Related

- [`docs/REGRESSION_WORKFLOW.md`](REGRESSION_WORKFLOW.md)
- [`docs/AGENT_INVARIANTS.md`](AGENT_INVARIANTS.md)
