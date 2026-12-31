---
name: labs-mobile-ux
description: Find and fix what looks wrong on phones and tablets in a Labs app — picture it at seven widths with every menu open, read the contact sheets, check each against a named smell list, fix, re-shoot. Use when a user says an app "looks weird on mobile", "jumbled", "cramped", has "weird margins on phone", or asks to make an app responsive or check it on a narrow screen.
---

<!-- AUTO-GENERATED from .agents/skills/labs-mobile-ux/SKILL.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

# Labs mobile UX

The 390px floor test (`e2e/smoke/responsive-all-apps.spec.ts`) proves an app _works_ on a phone:
no sideways scroll, nothing cut off, no tiny tap targets. It cannot tell you an app _looks right_.
Inset bars, stacked gutters and a toolbar that strands its last button on a row of its own all
pass it. This skill covers that gap.

Standards: [`docs/RESPONSIVE_DESIGN.md`](../../../docs/RESPONSIVE_DESIGN.md) § Conventions for Labs
apps. Rule: [`responsive-design.mdc`](../../rules/responsive-design.mdc).

## 1. Look at every width

```bash
npm run look -- /<app>/ --widths 360,390,430,550,700,820,1024
```

It uses this checkout's dev server, or starts one. It opens menus and panels (by touch below 900px),
lists the faults it measured, worst first, says what it did not reach, and writes one contact sheet
per width to `.cache/look/`. Without `--widths` it looks at 390, 768 and 1440. Flags:
`--press "Button name"` (press this first), `--seconds 90` (press more of a big app), `--full` (the
whole page, not one screen), `--out <folder>` (put the sheets there), `--base <url>` (e.g. the live
site).

The in-between widths matter most. Apps get tested at 390 and 1280; 550 and 820 are where layouts
nobody looked at live.

## 2. Read every contact sheet

**Open each PNG and look.** The measured faults are a floor, not a verdict. For each width, walk
[`references/smells.md`](references/smells.md) top to bottom and note every hit with its width.

Read the measured list with judgment: a lone control on its own row is a smell only when it
_wrapped_ there. A primary button placed alone above a row of icons is a design choice.

## 3. Fix, smallest first

A CSS change at a breakpoint is a fix. A restructure (moving controls between regions, a new
sheet or panel) is new UI: post the [`labs-ux-journey`](../labs-ux-journey/SKILL.md) sketch first.

- If the bar or first screen is over budget (§ Rank first, then lay out), start there. Rank the
  controls and fold some: no amount of spacing fixes a screen that holds too much.
- Fix in the app's CSS at the breakpoint where the smell starts (xs 480, sm 640, md 900).
- When a bar's room depends on a sidebar, not the window, use a container query on the column.
  Viewport breakpoints guess wrong whenever a sidebar comes and goes.
- Touch sizes go in `@media (pointer: coarse)`, so desktop density holds.
- Unlayered MUI and emotion CSS beats layered app rules and ties unlayered ones. If a rule does not
  apply, check computed style before writing a second rule.

## 4. Re-shoot and prove it

Look again and read the new sheets. Then add a test that fails on the old code — the
drums specs in `e2e/smoke/layout-heuristics-drums.spec.ts` show the shapes (rows share a top, a
box stays inside its card). Revert the fix, watch it fail, restore it
([`guardrails-must-be-falsifiable.mdc`](../../rules/guardrails-must-be-falsifiable.mdc)).

## 5. Get a second eye on big changes

For a layout restructure, run [`labs-ux-review`](../labs-ux-review/SKILL.md) and hand the reviewer
the contact sheets, not your diff, so it judges what a user sees.

## 6. Codify what was new

A smell you found by eye that `npm run look` missed: add it to `references/smells.md`. If you can
measure it, add the check to `e2e/helpers/lookInPage.ts`, and to
`e2e/smoke/look-checks.spec.ts` a page it must flag and one it must pass.

## Output

Report per app: the smells found (width + name), what you changed, the before/after sheet paths,
and the test that now guards it. Say which findings were measured and which you saw by eye.
