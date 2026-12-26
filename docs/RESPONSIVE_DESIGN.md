# Labs responsive design

Canonical responsive practices for Labs micro-apps. Agents and humans use this when adding or changing layout/CSS.

**Enforcement:** the registry-driven floor `e2e/smoke/responsive-all-apps.spec.ts` (every app at 390px, on its first screen and on each sample-data screen in the route registry), layout smokes (`npm run verify:layout`), [`.cursor/rules/layout-no-horizontal-scroll.mdc`](../.cursor/rules/layout-no-horizontal-scroll.mdc), [`.cursor/rules/responsive-design.mdc`](../.cursor/rules/responsive-design.mdc).

## Breakpoints (shared scale)

Use these **width** breakpoints unless an app `DESIGN.md` / `LAYOUT.md` documents a deliberate exception. Values match common Labs CSS (`stanza`, `lyrefly`, shells).

| Token name (docs) | Width    | Typical use                                 |
| ----------------- | -------- | ------------------------------------------- |
| `--labs-bp-xs`    | `480px`  | Narrow phones; force single-column grids    |
| `--labs-bp-sm`    | `640px`  | Phones / small landscape; stack toolbars    |
| `--labs-bp-md`    | `900px`  | Tablets; collapse dual panes / dense chrome |
| `--labs-bp-lg`    | `1200px` | Optional wide desktops                      |

CSS **cannot** read custom properties inside `@media` queries. Keep the numeric values in sync with [`src/shared/layout/labs-breakpoints.css`](../src/shared/layout/labs-breakpoints.css) comments and app tokens for padding/gaps.

Prefer **mobile-first** `min-width` enhancement when starting a new surface. Existing apps may use `max-width` collapse — either is fine if breakpoints match the table.

## Principles

1. **No accidental horizontal page scroll** — see layout-no-horizontal-scroll rule. Wide tables/notation get an opt-in host.
2. **Fluid type and space** — prefer `clamp()` for titles; reduce shell padding on small viewports via tokens, not one-off magic numbers.
3. **Stack before squash** — toolbars, header + account, and master–detail become columns under `--labs-bp-sm` / `--labs-bp-md`.
4. **Grids that fit** — `auto-fill` + `minmax()` with a **smaller min** under 640px (or `1fr` under 480px when two columns would fight, as on Lyrefly shelf).
5. **Touch targets** — ≥44px on coarse pointers for icon controls (`pointer: coarse`).
6. **Safe areas** — sticky footers / zen docks use `env(safe-area-inset-bottom)`.
7. **One primary CTA per viewport** — do not “solve” small screens by adding more chrome ([`UX_AGENT_GUIDE.md`](UX_AGENT_GUIDE.md)).

## Mobile interaction parity

Every **primary CUJ** (the app's `CUJs.md`, or the obvious core loop when none exists) must be
completable at **390px** with a coarse pointer. Graceful degradation is encouraged — collapse dual
panes to tabs/accordion, move dense desktop chrome behind a menu, stack toolbars — but "desktop
only" for a primary journey needs an explicit note in the app's `LAYOUT.md` / `DESIGN.md` naming
the degraded path (e.g. notation editors may degrade to view + basic controls).

The enforced floor (`e2e/smoke/responsive-all-apps.spec.ts`, runs per app in scoped e2e):

- **No page-level horizontal scroll** at 390x844. Legit wide regions (tables, notation, film
  strips) opt in with `data-labs-allow-horizontal-scroll` or `.labs-horizontal-scroll-host`.
- **No control cut off at the screen edge** (`e2e/helpers/clippedControlHeuristic.ts`). An
  `overflow: hidden` shell turns a too-wide layout into controls that simply vanish, and the
  scroll check above cannot see that: Palette's Images and Seed tabs, Colors slider, Export and
  Copy were all unreachable on phones while that check stayed green.
- **No interactive element below 24x24px** (WCAG 2.5.8 floor; 44px stays the comfort target for
  icon controls per the coarse-pointer rule). Grow hit areas with `@media (pointer: coarse)`
  blocks so desktop density is unchanged — see `bpmInput.css`, `drums.css`, `pulse.css` for the
  pattern. Canvas content that legitimately renders tiny (thumbnail mockups, stage figures) opts
  out with `data-labs-allow-small-touch-target` plus a source comment.

- **No new serious accessibility fault** (axe, WCAG 2.2 A and AA) and **no more text under 12px**
  than `e2e/smoke/phoneFloorBaseline.json` records. Those numbers only go down. After a fix, lower
  them: `LABS_UPDATE_PHONE_BASELINE=1 npm run test:e2e -- responsive-all-apps --workers=1`.

Route floors come from `e2e/routeRegistry.ts` — a new app, or a new sample-data screen
(`?e2eSeed=1`), inherits these checks with zero extra spec code. Per-app `layout-heuristics-*.spec.ts` files stay for
app-specific assertions (padding, contrast, deeper routes).

## Conventions for Labs apps

These are the patterns that keep coming up across the portfolio. Each one names the failure it
prevents.

### Parity means every task, not every pixel

A phone layout may hide, fold or reorder chrome. It may not drop a task. Before you collapse
something, list what it does and confirm each job still has a path at 390px. Two shapes recur:

- **Hover-only and drag-only input.** HTML5 drag-and-drop does not fire on touch, and there is no
  hover. Every drag needs a tap path (Darbuka: tap a palette cell to insert) and every hover reveal
  needs a tap or focus path.
- **Keyboard shortcuts.** Fine as accelerators; never the only way to an action.

### Tool palettes become bottom sheets under `md`

An editor with a side palette (notes, colours, stamps) must not stack the palette under the page
on phones: the thing you edit and the thing you edit it with end up a screen apart, and every
insert costs two scrolls. Under 900px make the palette a **sticky bottom sheet**:

- Collapsed: one 48px bar with the palette's name and a chevron (`aria-expanded`, `aria-controls`).
- Open: `max-height` about 40-45dvh, scrolls inside (`overscroll-behavior: contain`).
- Opening it scrolls the edited surface clear of the sheet's top edge.
- Desktop keeps the sidebar; the toggle is `display: none` there.
- Pad for `env(safe-area-inset-bottom)`.

Reference: Darbuka (`src/drums/App.tsx` `palette-sheet-*`, `src/drums/LAYOUT.md`).

### One gutter

Nested shells each adding padding (page, workspace, card) cost a phone 50-80px of width. Under
`sm` the page gets **one** gutter (12-16px) and full-bleed bars (title, transport) go edge to edge.
Cards keep their inner padding; their wrappers do not add more.

### Toolbars: two rows, by job

A transport bar on a phone is two rows: **transport and tools** (Play, metronome, settings) on
top, **parameters** (meter, tempo) full width below. Do not let `flex-wrap` decide: it produces
three ragged rows that change with every label. Use `grid-template-areas`.

On wider screens the same bar is **one row**. Switch between the two on the bar's own column with
a container query, not the window: when a sidebar appears at `md`, a 1024px window leaves the
column as narrow as a 700px tablet, and viewport breakpoints stranded drums' tools on a third row
at both.

### Every grid shell names its column

`display: grid` with only `grid-template-rows` makes an implicit `auto` column that grows to the
widest unwrapped child. Toolbars then never wrap, and an `overflow: hidden` ancestor cuts them off.
Any grid used as a page or panel shell sets `grid-template-columns: minmax(0, 1fr)`.

### `overflow: hidden` on a shell hides bugs

Clipping the page shell is a fine backstop, but it converts every overflow bug into an invisible
one. When you add it, run the responsive floor (which now checks clipped controls) and look at the
phone screenshot yourself.

## Default checklist (before done)

When you touch layout or CSS on a primary route:

- [ ] Resize to ~390px and ~768px (or run the app’s layout-heuristics smoke at mobile).
- [ ] No page-level horizontal scrollbar.
- [ ] Primary actions reachable without covering content awkwardly.
- [ ] Images/media use `max-width: 100%` / `object-fit` containment.
- [ ] Flex/grid children that should shrink have `min-width: 0`.
- [ ] Sticky footers’ negative margins track shell horizontal padding tokens.
- [ ] Every drag or hover interaction on the route has a tap path.
- [ ] Grid shells set `grid-template-columns: minmax(0, 1fr)`.

## New / refactored apps

1. Import or copy breakpoint comments from `labs-breakpoints.css`.
2. Start from [`app-layout.starter.css`](../src/shared/templates/app-layout.starter.css) (already steps gutter at 600px — align new apps to **640** when convenient).
3. Add `e2e/smoke/layout-heuristics-<app>.spec.ts` covering **desktop and mobile** viewports + horizontal scroll on the main shell.
4. Document app-specific panes in `src/<app>/LAYOUT.md` when non-trivial.

## Verification

```bash
npm run verify:layout
npm run mobile:ladder -- /<app>/   # screenshots at 360..1024 + measured smells
```

The floor test proves an app works on a phone; the ladder shows whether it looks right. Skill
[`labs-mobile-ux`](../.agents/skills/labs-mobile-ux/SKILL.md) walks the contact sheets against a
named smell list.

Gesture example: `e2e/smoke/layout-heuristics-gesture.spec.ts` (includes a narrow viewport + horizontal-scroll check).
