---
paths:
  - 'src/lyrefly/**/*'
---

<!-- AUTO-GENERATED from .agents/rules/lyrefly.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

> Read before you change how Lyrefly looks. White Cube gallery with Riso Alley fluoro

# Lyrefly

Read [`DESIGN.md`](../../src/lyrefly/DESIGN.md) before you change the look.

- Riso Cube only: the main action is pink, in the darker shade that has enough contrast (`primary` in `risoCubeTheme.ts`). No theme picker.
- White Cube bones: 2px corners, titles in the font from `lyreflyFonts.ts`, hairline borders, editorial spacing. The workbench is flat, with no bordered card inside a card.
- Riso play on covers only: fluoro washes. Shelf covers sit straight with the soft `--lyrefly-shadow-cover`; only the big cover on a comic's profile page tilts slightly. The cover carries the weight; add status pills and one add-card slot.
- Use `--lyrefly-*` from [`risoCubeTheme.ts`](../../src/lyrefly/design/risoCubeTheme.ts), and `getAppTheme('lyrefly')` for MUI. Style in [`lyrefly.css`](../../src/lyrefly/styles/lyrefly.css) under `.lyrefly-app`, not hex in components.
