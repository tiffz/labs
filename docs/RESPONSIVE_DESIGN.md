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

## Rank first, then lay out

Fitting the desktop's controls into 390px gives a layout that passes every check and still feels
cluttered. A phone shows one thing at a time, so decide what that is before you write CSS.

**1. Rank every control on the screen.** Write the list in the journey sketch.

| Rank          | Test                                  | On a phone                                     |
| ------------- | ------------------------------------- | ---------------------------------------------- |
| **Act**       | You tap it most times you use the app | In the bar that stays on screen, full height   |
| **Read**      | You look at its value more than tap   | The value is the button: tap it to edit        |
| **Sometimes** | You use it on some visits             | One tap away, in a menu that names it in words |
| **Rarely**    | You set it once                       | In the settings panel                          |

**2. Put the content on the first screen.** The person came for the lyrics, the score or the photo.
If the first screen is all controls, fold more of them.

**3. Fold a tool, never its state.** A locked section shows its lock even though Lock lives in the
menu. Something that is off or empty needs no mark.

**4. Check the weight.** These are budgets for a phone. Go over one only with a reason.

| Budget                                       | Limit             |
| -------------------------------------------- | ----------------- |
| Height of sticky bars                        | 120px, two rows   |
| Height of sticky bars, phone held sideways   | 64px, one row     |
| Tap targets in a bar                         | 9                 |
| Heights in a row                             | 1, and it is 44px |
| Filled buttons on a screen                   | 1                 |
| Text sizes in a bar                          | 3                 |
| Frames around a control (card, panel, field) | 1                 |

An on state beside the filled button is a tint, not a second fill
([`SELECTION_VISUAL_HIERARCHY.md`](SELECTION_VISUAL_HIERARCHY.md)).

The shared tempo stepper cannot meet the 44px row: on touch it stacks two 24px buttons and stands
50px tall. Keep it out of a phone bar. `MusicValueStrip` shows the value and opens the stepper from it.

**5. Write names, not more icons.** Past three icons in a row, nobody can tell them apart. Keep the
two or three people know, and put the rest behind ⋯ with their names (`LabsMoreMenu`).

**6. Let the page scroll.** A shell with a fixed height and `overflow: hidden` keeps the browser's
address bar on screen and can put the end of the page out of reach: Chords' last lines were. Fix the
height on a desktop only, and make the bar sticky.

`npm run look` names a bar that takes too much, by its height, controls or text sizes. In a smoke,
`expectBarInBudget` (`e2e/helpers/phoneBar.ts`) holds the bar to them. The rest you check by eye.

Worked example, Words at 390px (`src/words/README.md` § Phone layout): 16 targets in three rows of
four heights became nine in two rows of one height. The bar went from 152px to 114px, and each
section from eight boxed icons to two plain ones and a menu.

## Polish

The small faults that make a screen feel careless. `e2e/helpers/polishHeuristic.ts` measures each
one on every app, at 390px and 1280px, and the floor fails on any.

| Rule                 | What it catches                                                    | Fix                                                       |
| -------------------- | ------------------------------------------------------------------ | --------------------------------------------------------- |
| `arrow-not-shared`   | A menu or panel arrow from an icon set, a character or the browser | `LabsDisclosureChevron`, `LabsSelect`                     |
| `arrow-off-centre`   | An arrow more than 1px off its control's middle                    | `align-items: center`, no vertical padding on one side    |
| `arrow-touches-text` | Under 3px between the label and its arrow                          | `gap: 0.375rem`                                           |
| `number-cut-off`     | A number wider than its field                                      | `box-sizing: content-box; width: 3ch` for three digits    |
| `wrong-font`         | A button or field in Arial, the browser's default                  | `labsChrome.css` sets it: import that, or `font: inherit` |
| `uneven-row`         | Neighbours on one row that differ by 2 to 9px in height            | One height token for the row, on the outer frame          |

It sees what is on screen when the page opens. For a menu or panel, open it in a smoke test and run
the same rules (see "what the bar and the cards fold away" in `layout-heuristics-words.spec.ts`).

A control that must break a rule takes `data-labs-polish-exempt` and a comment that says why.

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

- **Nothing out of line** (§ Polish), at 390px and again at 1280px.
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
  needs a tap or focus path. The words follow: where `useIsTouchPointer()` is true, write "tap" and
  leave out click, drop, hover, scroll and right-drag.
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
- Pin it with `bottom: var(--labs-cc-height, 0px)`. The cookie banner sets that to its height on a first
  visit; pinned at 0, the bar lies under the banner and cannot be tapped.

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

- [ ] Controls ranked, and the phone budgets met (§ Rank first, then lay out).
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
npm run look -- /<app>/ --widths 360,700,1440   # pictures with the menus open + measured faults
```

The floor test proves an app works on a phone; `npm run look` shows whether it looks right. Skill
[`labs-mobile-ux`](../.agents/skills/labs-mobile-ux/SKILL.md) walks the contact sheets against a
named smell list.

Gesture example: `e2e/smoke/layout-heuristics-gesture.spec.ts` (includes a narrow viewport + horizontal-scroll check).
