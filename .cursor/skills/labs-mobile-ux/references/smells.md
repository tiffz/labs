# Mobile smells

Each smell: what it looks like, why it happens, where the fix lives. **(M)** means
`npm run look` measures it, under the name shown; the rest you catch by eye on the contact sheet. Fix
values (gutters, sizes, breakpoints) live in [`docs/RESPONSIVE_DESIGN.md`](../../../../docs/RESPONSIVE_DESIGN.md)
— link to it, do not copy numbers from here.

## Layout

**Leftover desktop chrome.** A bar or card keeps its desktop inset, border and radius on a phone,
so it floats with a thin gutter on each side. _Fix:_ full-bleed bars under `md`
(§ One gutter).

**Stacked gutters.** Shell, section and card padding add up, so content fills two thirds of a
390px screen. **(M)** as `wide-gutter`, under 640px. _Fix:_ § One gutter.

**Implicit grid column.** A grid shell with no `grid-template-columns` sizes its column to the
widest child; an `overflow: hidden` ancestor then cuts controls off. **(M)** as `cut-off`. _Fix:_ § Every grid shell
names its column.

**Fixed-width media.** A canvas or SVG with an inline pixel width (VexFlow's `resize()` writes one)
overrides `width: 100%`. **(M)** as `sideways-scroll`. _Fix:_ remove the inline size after render
and let the `viewBox` scale it.

## Toolbars

**Ragged toolbar.** Rows of different lengths, controls scattered by `space-between`, or a row
count that changes at every width. **(M) partly:** only the two cases below. _Fix:_ § Toolbars.

**Lone wrapped control.** The last button of a row wraps onto a line of its own (the drums trash
icon at 360px). **(M)** as `ragged-row`. _Fix:_ do the math (n × size + gaps vs room), then shrink the gap, or the
size on coarse pointers at that width, staying above the touch floor (§ Principles, item 5).

**Stranded row.** A group of tools pushed to the right end of a row of its own, far from the
controls it belongs with. **(M)** as `ragged-row`. _Fix:_ keep it on its row with a grid area (§ Toolbars).

**Toolbar keyed to the window, not its column.** Right at 700, wrong at 1024, because a sidebar
appears at `md` and the column shrinks back. _Fix:_ container query on the column (§ Toolbars).

**Desktop squeezed.** Every desktop control is still on the bar, only smaller, and the content
starts halfway down. **(M)** as `heavy-bar`: its height, its number of controls and its text sizes.
_Fix:_ § Rank first, then lay out. Shrinking gaps is not a fix.

**Mixed heights.** Controls on one row at 28, 34 and 40px. **(M)** as `uneven-row`. _Fix:_ one
height token on the outer frame of each control (§ Polish).

## Controls

**Icon wall.** Four or more boxed icons in a row, on every card. _Fix:_ keep the two or three in
constant use, drop their boxes, and put the rest in a ⋯ menu with names.

**Hidden state.** Folding a control also hid that it was on. _Fix:_ show the state on the card
whenever it is not the default.

**Mismatched arrow.** Dropdown arrows of different shapes or sizes, off centre, or against the edge.
**(M)** as `arrow-*`. _Fix:_ `LabsDisclosureChevron` or `LabsSelect`, never an icon.

**Menu of pills.** A menu whose rows are outlined buttons. _Fix:_ plain rows, one hover wash.

**Tiny tap target.** **(M)** as `small-target`. _Fix:_ coarse-pointer bump, per
[`responsive-design.mdc`](../../../rules/responsive-design.mdc) item 7. Inside a field's edge, where
a full-size target would break the field, the hard floor is enough.

**Stretched field.** A number field grown to 300px with its value adrift in the middle. _Fix:_ grow
with `flex: 1`, cap with `max-width`.

**Competing primaries.** Two or three filled buttons in one phone screen. _Fix:_ one primary
([`ux-restraint.mdc`](../../../rules/ux-restraint.mdc) rule 4).

**Hover or drag only.** A tooltip, reveal-on-hover button, or HTML5 drag-and-drop with no tap path.
_Fix:_ § Mobile interaction parity.

## Type

**Clipped number.** "100" shows as "10" and half a zero. **(M)** as `number-cut-off`. _Fix:_
§ Polish.

**Tiny text.** Readable text under 12px. **(M)** as `small-text`. Icon-font ligatures are skipped.

**Card in card.** A framed panel inside a framed sheet. **(M)** as `box-in-box`. _Fix:_ the outer frame wins; drop the
inner border, radius and title.

## Dev-only noise

The `LOCAL` badge (`LocalDevBadge`) shows only on localhost. It is not a bug in the app.
