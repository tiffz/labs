# Lyrefly UX QA Process

Run this 5-layer loop before asking the owner to review any visible Lyrefly UI change. Do not rely on typecheck or a single desktop viewport.

## Layer 1 — Automated layout & theme invariants (every PR)

Runs automatically in `npm run presubmit` and CI:

- **Static CSS & token contracts:** `npx vitest run src/lyrefly/lyrefly-layout.test.ts`
  - `--app-slider-track` is defined in `design/risoCubeTheme.ts` and mirrored to `document.documentElement` (no `#7c3aed` purple slider leak in portaled popovers).
  - `.lyrefly-shelf-page` uses `--app-shell-gutter`.
  - `.lyrefly-layer-row__main` lays out horizontally (`flex-direction: row`).
  - `.lyrefly-studio-chip--active` uses secondary tint, never solid accent fill.
  - Studio and print/credit pickers use `outlined` MUI inputs, never `standard`.
- **Browser UX invariants:** `npx playwright test src/lyrefly/e2e/lyrefly-ux-invariants.spec.ts`
  - Zero horizontal scroll across `390, 768, 1024, 1440px`.
  - Empty Shelf restraint (no search bar, single `New comic`, no signed-out Encore footer text) and Riso fallback covers for blank stubs.
  - Shelf outer gutter `>= 16px` and header-to-content alignment `<= 2.5px`.
  - Brand Kits rows aligned within `2px` with zero clipped placeholders at `390px`.
  - Zero `#7c3aed` sliders on the left rail or inside portaled popovers.
  - Single-row Studio topbar (`<= 52px`) across `390–1440px`, comfortable hit targets (`>= 36px`), zero slider-label overlap.
  - Visual calm (`<= 1` solid `#e40071` CTA per surface).
  - Horizontal layer rows, safe destructive confirmations (layer clear/delete & page delete), inline Print & bleed editor (no nested popover, zero colliding labels, `>= 28px` chips, `>= 12px` text), and full-width phone drawers layered above the left rail.

## Layer 2 — Multi-width contact sheets (`npm run look`)

After every UI edit, shoot both surfaces across phone, tablet, laptop, and desktop:

```bash
npm run look -- "/lyrefly/" --widths 390,768,1440 --out .cache/look-audit/shelf-empty
npm run look -- "/lyrefly/?e2eSeed=1" --widths 390,768,1440 --out .cache/look-audit/shelf-seeded
npm run look -- "/lyrefly/?e2eSeed=1" --press "Midnight Courier" --widths 390,768,1024,1440 --seconds 75 --out .cache/look-audit/studio
```

Bar: **0 measured faults** in `faults.txt`, plus manual inspection of every PNG against [`DESIGN.md`](DESIGN.md), [`docs/TASTE.md`](../../docs/TASTE.md), and `.agents/skills/labs-mobile-ux/references/smells.md`.

## Layer 3 — Visual regression baselines

Run scoped visual regression (`npm run test:e2e:visual`) when changing layout or shared chrome and triage any diff against [`docs/VISUAL_JUDGE_RUBRIC.md`](../../docs/VISUAL_JUDGE_RUBRIC.md).

## Layer 4 — Independent Senior UX pixel audit

Before shipping a major layout or chrome change, spawn a fresh read-only reviewer inspecting the rendered PNG contact sheets against `.claude/agents/labs-review-ux-design.md`, [`DESIGN.md`](DESIGN.md), and [`docs/TASTE.md`](../../docs/TASTE.md). Fix every verified Blocker and Should-fix until **0 Blockers** remain.

## Layer 5 — Blind fresh-player rounds (`labs-fresh-player`)

Before handing a major redesign to the owner, run 3 blind browser testers starting from an empty `/lyrefly/` with zero hints:

1. Impatient phone user (`390×844`) — start a sketch or comic, draw, undo, inspect layers/color.
2. Curious desktop newcomer (`1440×900`) — explore Shelf, create a comic, open Studio panels, export/print.
3. Hard-to-please Procreate/CSP comic artist (`1024×768`) — test Pentel feel, eraser, flatting, layers, color, pages, print bleed.

Fix every "would quit" bug and every confusion hit by 2+ testers, add a regression test, and repeat with fresh testers until **2 consecutive rounds** finish clean. Deliver before/after screenshots with the handoff.
