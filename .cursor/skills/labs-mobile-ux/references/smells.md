# Mobile smells

Each smell: what it looks like, why it happens, where the fix lives. **(M)** means
`npm run mobile:ladder` measures it; the rest you catch by eye on the contact sheet. Fix values
(gutters, sizes, breakpoints) live in [`docs/RESPONSIVE_DESIGN.md`](../../../../docs/RESPONSIVE_DESIGN.md)
— link to it, do not copy numbers from here.

## Layout

**Leftover desktop chrome.** A bar or card keeps its desktop inset, border and radius on a phone,
so it floats with a thin gutter on each side. _Fix:_ full-bleed bars under `md`
(§ One gutter).

**Stacked gutters.** Shell, section and card padding add up, so content fills two thirds of a
390px screen. **(M)** as "no control within 24px of the left edge" under 640px. _Fix:_ § One gutter.

**Implicit grid column.** A grid shell with no `grid-template-columns` sizes its column to the
widest child; an `overflow: hidden` ancestor then cuts controls off. _Fix:_ § Every grid shell
names its column.

**Fixed-width media.** A canvas or SVG with an inline pixel width (VexFlow's `resize()` writes one)
overrides `width: 100%`. **(M)** as page sideways scroll. _Fix:_ remove the inline size after render
and let the `viewBox` scale it.

## Toolbars

**Ragged toolbar.** Rows of different lengths, controls scattered by `space-between`, or a row
count that changes at every width. **(M) partly:** only the two cases below. _Fix:_ § Toolbars.

**Lone wrapped control.** The last button of a row wraps onto a line of its own (the drums trash
icon at 360px). **(M)** _Fix:_ do the math (n × size + gaps vs room), then shrink the gap, or the
size on coarse pointers at that width, staying above the touch floor (§ Principles, item 5).

**Stranded row.** A group of tools pushed to the right end of a row of its own, far from the
controls it belongs with. **(M)** _Fix:_ keep it on its row with a grid area (§ Toolbars).

**Toolbar keyed to the window, not its column.** Right at 700, wrong at 1024, because a sidebar
appears at `md` and the column shrinks back. _Fix:_ container query on the column (§ Toolbars).

## Controls

**Tiny tap target.** **(M)** _Fix:_ coarse-pointer bump, per
[`responsive-design.mdc`](../../../rules/responsive-design.mdc) item 7. Inside a field's edge, where
a full-size target would break the field, the hard floor is enough.

**Stretched field.** A number field grown to 300px with its value adrift in the middle. _Fix:_ grow
with `flex: 1`, cap with `max-width`.

**Competing primaries.** Two or three filled buttons in one phone screen. _Fix:_ one primary
([`ux-restraint.mdc`](../../../rules/ux-restraint.mdc) rule 4).

**Hover or drag only.** A tooltip, reveal-on-hover button, or HTML5 drag-and-drop with no tap path.
_Fix:_ § Mobile interaction parity.

## Type

**Tiny text.** Readable text under 12px. **(M)** Icon-font ligatures are skipped.

**Card in card.** A framed panel inside a framed sheet. _Fix:_ the outer frame wins; drop the
inner border, radius and title.

## Dev-only noise

The `LOCAL` badge (`LocalDevBadge`) shows only on localhost. It is not a bug in the app.
