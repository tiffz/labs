# Palette Generator — critical user journeys

## CUJ-001 — App boot

Load `/palette/`, see full-bleed random palette with thumbnail strip.

## CUJ-002 — Image sampling

Upload image(s), browse thumbnail proposals, copy hex from stripes.

**Verification:** `e2e/smoke/palette-image-sampling.spec.ts` uploads four flat colour bands and checks each band shows up as a stripe of its colour.

## CUJ-003 — Seed harmonies

Pick seed color, generate harmony suggestions, switch thumbnails.

## CUJ-004 — Random + profiles

Shuffle random palettes; adjust mood preset and lightness/chroma bounds.

## CUJ-005 — Share palette link

Copy share link from the toolbar; open it in a new tab and see the same colors (including image-sourced palettes).

**Verification:** `e2e/smoke/palette-image-sampling.spec.ts` (copies the link of the image-sourced palette, opens it in a new tab, compares stripe colours); `e2e/smoke/palettegen.spec.ts` (decodes a hand-written link).
