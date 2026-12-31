---
paths:
  - 'src/stanza/stanza-viewer-layout.css'
  - 'src/stanza/stanza.css'
  - 'src/stanza/components/StanzaViewerLayout.tsx'
  - 'src/stanza/components/StanzaWorkspace.tsx'
  - 'src/stanza/components/StanzaSectionMetronomeRail.tsx'
  - 'src/stanza/components/StanzaSuggestSectionsDialog.tsx'
  - 'src/shared/beat/**'
---

<!-- AUTO-GENERATED from .agents/rules/stanza.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

> Read before you change the Stanza viewer's layout or CSS, or tempo, beat, key or section detection in any app. Which file owns widths, and why only real audio settles a tempo question

# Stanza

## Viewer layout

[`LAYOUT.md`](../../src/stanza/LAYOUT.md) is the source.

- Widths, grid columns and side padding live in `stanza-viewer-layout.css` and tokens on `.stanza-app`, never in `sx`. The viewer uses `StanzaViewerLayout`, not a new `Box` shell.
- `.stanza-viewer-workbench` sets `width: var(--stanza-viewer-content-width)`, not `100%` with a `max-width`. Library and grid stay inside it. Never put `mx: auto` on `.stanza-viewer-body-grid` alone.
- Never pin `.stanza-app` to `100dvh` or cap the library's height: it takes room from the video. The library is a natural-height footer below `.stanza-viewer-scroll`, and the page may scroll.
- Check at about 1100px wide and run `e2e/stanza-viewer-layout.spec.ts`.

**Drum notation** ([`PRACTICE_RAIL.md`](../../src/stanza/PRACTICE_RAIL.md)): `.stanza-drums-notation-frame` keeps `overflow: visible` and `flex-shrink: 0`, with no `min-height: 0`. Never put `overflow-x: auto` on `.drum-notation-mini`, or `overflow: hidden` on `.vexflow-mini-container`. Check it at 320px.

## Tempo, key and sections

- Changing detection? Read [`eval/README.md`](../../src/shared/beat/eval/README.md) and run `__stanzaTempoEval()` on real audio, before and after. Synthetic drums get denser as they get faster, so they pass wrong logic. Also test together the changes that do nothing alone.
- For octave or consensus logic, update [`TEST_MATRIX.md`](../../src/shared/beat/TEST_MATRIX.md) and run `ioiTempoHint.test.ts`. If you move tests out of `beat/regression/`, fix the paths in CI and `scripts/run-staged-tests.mjs`.
- Tempo, sections and key run on uploaded audio. YouTube songs get tempo only, by listening to the shared tab ([ADR 0005](../../docs/adr/0005-shared-find-the-beat-analyzer.md), [`ANALYZE.md`](../../src/stanza/ANALYZE.md)). Do not bring back a separate Find the Beat app.
