---
paths:
  - 'src/shared/audio/**/*'
  - 'src/shared/playback/**/*'
  - 'src/shared/components/music/**/*'
  - 'src/shared/hooks/useChartChordPlayback.ts'
  - 'src/shared/notation/**/*'
  - 'src/**/hooks/*Playback*'
  - 'src/**/components/*Playback*'
  - 'src/**/components/*Renderer*'
  - 'src/encore/originals/**/*'
  - 'src/stanza/components/stanzaWorkspace/**'
  - 'src/words/components/WordsSectionSettingsMenu.tsx'
  - 'src/words/components/WordsSoundSettingsPanel.tsx'
  - 'src/words/hooks/useWordsMenuDismiss.ts'
---

<!-- AUTO-GENERATED from .agents/rules/playback.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

> Read before you edit playback, sound timing, metronomes, notation, drums or music pickers in any app. Loading states, stable props, stopping, menus in portals, and which drum profile to use

# Playback, notation and drums

Read [`PLAYBACK_HOOK_PATTERN.md`](../../src/shared/hooks/PLAYBACK_HOOK_PATTERN.md) and [`PLAYBACK_RENDERING_AUDIT.md`](../../src/shared/music/PLAYBACK_RENDERING_AUDIT.md) first. Smokes: `e2e/playback-ui-regressions.spec.ts`.

- **When a sound plays:** read [`SHARED_AUDIO_PLATFORM.md`](../../docs/SHARED_AUDIO_PLATFORM.md) before you change it. Queue every click and note ahead on the audio clock, by more than a slow frame lasts. Never play one from an animation frame or an effect at the moment it is due: those are this repo's late, lost and doubled beats.
- **Loading:** `!data` is not "not found". Derive `activeSong = draft ?? live.entity` while rendering.
- **Stable props:** no inline `{}` into `DrumNotationMini`, score renderers or pickers in portals.
- **Stop:** check `playbackGenerationRef` after every `await`, and use the real `stopAll()`. Test stopping during a slow `ensureInstrument`.
- **Score order:** format, make beams, draw, redraw stems, draw beams, then the highlight.
- **Music font:** the first draw waits for `useVexFlowMusicFontReady`, or notes flash as wrong glyphs. Only export skips it, after `ensureVexFlowFontsLoaded`.

## Menus in portals

- Trigger and menu share one `appearance`, through `resolvePlaybackFieldSelectMenuAppearance()`.
- A click-outside handler lets through `.shared-playback-field-select-popover` and `isDrumPatternEditMenuTarget` (its paper and its modal root). Call `resolveEventTargetElement` before `.closest()`: the target can be a text node.

## Inline drums (`DrumAccompaniment`)

[`SHARED_UI_CONVENTIONS.md`](../../src/shared/SHARED_UI_CONVENTIONS.md) § Inline drum panels, [`inlineDrumUxDefaults.ts`](../../src/shared/components/music/inlineDrumUxDefaults.ts).

- Spread `getInlineDrumUxProps(...)`: `settings-panel` (Encore Originals, Chords; audio off), `practice-rail` (Stanza; audio on) or `sidebar-compact` (audio on). Do not set `hidePatternInput` or `presetLayout` by hand unless the app owns the pattern field.
- An app with its own field adds `{ hidePatternInput: true, hideDarbukaLink: true }` (as Words does in `WORDS_HOST_INPUT_DRUM_UX`). The Edit menu keeps the pattern. The Darbuka icon goes on the app's field.
- Editing opens a menu (`patternEditing: 'menu'`), never an always-open `inline` editor. Use `readOnly` to show only. Never use `below-notation`.
- Freeze the open menu with `anchorPosition` and keep its variations row's space. The stage never shows a bare preset name. Dice tips use `DRUM_PATTERN_EDIT_TIP_Z_INDEX`.
- Save what people type: `drumPattern` on a Stanza song, session or chord settings in Encore, `templateNotation` in a Words section. Sync changes need merge and save tests.

## `DrumNotationMini`

- Never put `overflow-x: auto` on `.drum-notation-mini`: it adds a second, vertical scrollbar. Use its `.drum-notation-mini-x-scroll` wrapper, which keeps `overflow-y: hidden`.
- In `computeMiniNotationLayout`, `staveHeight` is fixed and `renderHeight` grows to the taller of host and content. Never shrink the staff to make room.
- Space for the metronome dots comes from `stave.getYForLine(4)` (`resolveMiniNotationRenderHeight`). `overflow: hidden` on `.vexflow-mini-container` clips them.
- Check it in a browser about 320px wide, not only in `/ui/`.
