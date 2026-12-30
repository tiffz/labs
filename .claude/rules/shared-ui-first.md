---
paths:
  - 'src/**/components/**/*'
  - 'src/**/App.tsx'
---

<!-- AUTO-GENERATED from .agents/rules/shared-ui-first.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

> Read before you build, copy or replace a control, menu, slider, dialog or form field. Reuse the shared one, and check the app's intentional diversions before you swap one out

# Shared UI first

Before adding a **new** control, menu, slider, popover, or playback field:

1. Search **`src/shared/components`** and open **`/ui/`** (or `src/ui/generatedSharedCatalog.ts`).
2. Read the matching section in [`SHARED_UI_CONVENTIONS.md`](../../src/shared/SHARED_UI_CONVENTIONS.md).
3. Prefer **token overrides** and documented class hooks over forking markup.

## Found it? Reuse it, or say why not (never silently fork)

If the search turns up a shared component for the control you are about to build, **use
it.** A fit problem — "it's a raw button and this app is MUI", "it needs a font this app
doesn't load", "the accent is the wrong colour", "it has settings this surface doesn't
need" — is a **theming/config task** (add an `appearance`, load the font, override a
token, pass a prop), **not** a reason to hand-roll a bespoke replacement.

If you still believe divergence is right, decide it ([`AGENTS.md`](../../AGENTS.md) § Decide it
yourself) and record it as an intentional diversion (below).

**Cautionary tale (`shared-ui-reimplementation`):** the Encore Originals metronome was
first hand-rolled as a one-off MUI `IconButton` because the shared `MetronomeSplitControl`
"wouldn't fit the MUI toolbar". It took three rework rounds (bespoke button → bare shared
toggle → shared split control) before landing on the shared control themed with an
`encore` appearance — what should have happened first. The font was already loaded; the
"fit" was a ~20-line CSS appearance block. Every rationalisation for forking was a theming
task in disguise.

## Must reuse (do not copy)

| Need                                    | Use                                                                                  |
| --------------------------------------- | ------------------------------------------------------------------------------------ |
| 0–1 mix / gain rail                     | `AppLinearVolumeSlider` (+ `labs-volume-slider` / `PlaybackVolumeRow` for mute rows) |
| BPM / playback speed (portable toolbar) | `BpmInput`, `PlaybackSpeedControl`                                                   |
| Sound / style pickers                   | `PlaybackSoundSelect`, `ChordStyleInput` + `appearance`                              |
| Floating panel + nested menu            | `AnchoredPopover`, `playbackFloatingPanelSlotProps`                                  |
| Tooltips on icon buttons                | `AppTooltip` + **`aria-label`** on the control                                       |
| Multi-panel app shell                   | `AppShellLayout` + app `*-layout.css`                                                |

## Intentional diversions (do not “unify” away)

Shared controls are often **portable** versions of a flow that is **first-class** elsewhere. Before replacing an app-local control with a shared one, check the app `README.md` / `ARCHITECTURE.md` for an **Intentional diversions** section and [`SHARED_UI_CONVENTIONS.md`](../../src/shared/SHARED_UI_CONVENTIONS.md) § First-class vs portable.

Canonical example: **Count Me In** keeps custom `BpmControl` (always-visible slider / presets) — do **not** replace with compact `BpmInput`. Count’s subdivision mixer native ranges are similarly first-class.

When introducing a new diversion: document the shared alternative + journey reason in the owning app README before merging.

## Anti-patterns

- Raw `import Slider from '@mui/material/Slider'` for volume/gain — use `AppLinearVolumeSlider` (0–1 or pass `min`/`max` for 0–100).
- Using `AppSlider` for volume/mute rows — use `AppLinearVolumeSlider` / `PlaybackVolumeRow`.
- Hand-rolled popover menus for playback fields — use `PlaybackFieldSelectTrigger` / `playbackFieldSelectPopoverSlotProps`.
- Deep MUI selector overrides when a token family (`--pfs-*`, `--bpm-*`) exists.
- App-local duplicate of logic already in `src/shared/music/**` or `src/shared/notation/**`.
- Replacing a documented first-class control with its portable shared cousin “for consistency.”
- Hand-rolling a bespoke control when a shared one exists, rationalised by a fit/theming/font gap — theme the shared control (appearance / token / font / prop) or say why not; do not fork silently (`shared-ui-reimplementation`).

Encore-only row primitives: [`src/encore/UI_PRIMITIVES.md`](../../src/encore/UI_PRIMITIVES.md).

New shared primitive → `/ui` demo + `SHARED_UI_CONVENTIONS.md` entry ([`src/shared/AGENTS.md`](../../src/shared/AGENTS.md) § Rules).
