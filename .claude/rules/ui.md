---
paths:
  - 'src/**/*.tsx'
  - 'src/**/*.css'
  - 'src/**/components/**'
  - 'src/**/phases/**'
  - 'src/shared/templates/**'
  - 'src/shared/ui/**'
  - 'src/ui/**'
  - 'public/styles/**/*.css'
---

<!-- AUTO-GENERATED from .agents/rules/ui.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

> Read before you add or change anything people see or press. Controls, layout, CSS, icons, focus, labels and words, then the last look

# Screens

What the owner likes: [`TASTE.md`](../../docs/TASTE.md). Then read the app's `DESIGN.md`, `COPY_STYLE.md` and its README's **Intentional diversions**.

## Take away first

- Remove what the screen works without. _Before:_ each of three cards says "Uploading 3 of 10" over its own bar. _After:_ one bar for the tab, and a small spinner on each card.
- One loud button on a screen. _Before:_ Save, Share and Export all filled. _After:_ Save filled, the other two as icons.
- Group with space. _Before:_ a bordered card inside a card. _After:_ one card, hairlines inside.
- The same act has the same component and the same verb everywhere.
- Colours, shadows and spacing come from tokens, never ad-hoc hex. Text never touches its box's edge.

## Reuse the shared control

Search `/ui/` (`src/ui/generatedSharedCatalog.ts`) and [`SHARED_UI_CONVENTIONS.md`](../../src/shared/SHARED_UI_CONVENTIONS.md) before you build one.

- A wrong look, font or extra setting is a theming job: set `appearance`, a token (`--pfs-*`, `--bpm-*`) or a prop. Do not write your own or override deep MUI selectors.
- Volume and gain: `AppLinearVolumeSlider`, or `PlaybackVolumeRow` with mute. Never `AppSlider` or MUI `Slider`. Tempo and speed: `BpmInput`, `PlaybackSpeedControl`. Sound and style: `PlaybackSoundSelect`, `ChordStyleInput`. Popovers: `AnchoredPopover`, `playbackFloatingPanelSlotProps`. Playback menus: `PlaybackFieldSelectTrigger`. Tooltips: `AppTooltip`. Panels: `AppShellLayout`. Encore rows: [`UI_PRIMITIVES.md`](../../src/encore/UI_PRIMITIVES.md).
- Never swap a documented diversion for its shared cousin (Count Me In keeps `BpmControl` and its mixer sliders). If you must differ, write the reason in the app README.
- In-app links are real links: an `href` plus `handleSpaLinkClick`, so opening a new tab and copying the address work ([§ In-app navigation links](../../src/shared/SHARED_UI_CONVENTIONS.md#in-app-navigation-links-spa)).
- Music and notation logic stays in `src/shared/`. A new shared control needs a `/ui/` demo and a conventions entry.

## Layout

[`RESPONSIVE_DESIGN.md`](../../docs/RESPONSIVE_DESIGN.md): breakpoints are 480, 640, 900 and 1200px. Add none without a `DESIGN.md` reason.

- Decide what the phone shows and fold away the rest; do not shrink the laptop page. Every main task works at 390px. Under 900px, tool palettes become a sticky bottom sheet.
- The page never scrolls sideways. Fix the child: `min-width: 0`, `max-width: 100%`, grid columns `minmax(0, 1fr)`. Never put `overflow-x: auto` on a page. Wrap wide tables or scores in `labs-horizontal-scroll-host` with `data-labs-allow-horizontal-scroll`.
- Touch targets are 44px under `@media (pointer: coarse)`. Below 24px, only canvas content tagged `data-labs-allow-small-touch-target`. Drag and hover always have a tap path.
- A sticky footer's negative margin matches the shell padding. Full height sets `100vh` and then `100dvh`.
- Check: `npx playwright test e2e/smoke/responsive-all-apps.spec.ts --grep "/<app>/"`.

## CSS that does nothing

MUI and Material Symbols load **unlayered**, so they beat anything in `@layer`, whatever its specificity. Put overrides in the file's unlayered part, double the class (`.x.x`) to beat MUI, and comment why. Read the computed value in a browser before and after. In shared parts, prefer `var(--token, fallback)`.

- Leave the global `prefers-reduced-motion` and `.skip-to-main` in `shared.css` alone. Turn one essential animation back on inside its own reduced-motion query.

## Icons

- The button is at least 1.5 times the glyph's `font-size`. Shrink the glyph, not the layout. Set `font-size` with `width` and `height`; pin `min-height` if the button's height comes from its content.
- Never set `width: auto` on an icon without a matching `html.icons-pending` width: the layout jumps when the font loads.
- Name icons as whole strings. After a new one, run `npm run generate:icon-font` and commit the font and its JSON.

## Selected and focused

- An option inside a panel or chip row is a tint (`--labs-selection-secondary-*`). Only Play or the one main button is solid, one per bar. A metronome that is on is a tint beside a filled Play; the default, Piano and MIDI themes still fill it, and changing them is the owner's call. [`SELECTION_VISUAL_HIERARCHY.md`](../../docs/SELECTION_VISUAL_HIERARCHY.md); add new patterns there.
- Map `--theme-primary` and `--theme-focus-ring` once on the app shell. Menus in a portal need both on the portal's own class; metronome toggles use `--metro-accent`.
- Ring outside on toolbars, inside in popovers, never both. No `outline: none` without `:focus-visible`. `overflow: hidden` clips rings: use `.labs-focus-ring-host` on sticky bars. [`FOCUS_THEMING.md`](../../docs/FOCUS_THEMING.md).

## Keyboard and screen reader

- One `<main id="main">` after `<SkipToMain />`. Every icon button has an `aria-label`; the tooltip does not count. Muted text meets WCAG AA (not `#94a3b8`).
- Menus: `useLabsDisclosureMenu`, focus the first item, arrows move, Esc closes and returns focus. Never set `disableEnforceFocus` or `disableRestoreFocus` unless [`A11Y_MENU_PATTERNS.md`](../../docs/A11Y_MENU_PATTERNS.md) says so.
- Import MUI by path (`@mui/material/Button`). Lazy-load heavy dialogs.

## Words

[`USER_COPY_STYLE.md`](../../docs/USER_COPY_STYLE.md). A button names what happens: _before_ "Submit", _after_ "Sign in with Google". An error says what happened and what to do next. An empty state is one headline, one line and one button. Straight apostrophes, no em dashes. Ask for a permission in one honest line.

## Look last

After your last edit, open the screen in the state that was reported, with its menus open, at phone and laptop width. Fix what someone would point at next. If a reference picture changed, judge it with skill `labs-visual-regression`; never update it unseen.
