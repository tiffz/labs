# Chords App

**Agents:** [`AGENTS.md`](AGENTS.md) · shared pickers: [`/ui/`](/ui/) · copy: [`docs/USER_COPY_STYLE.md`](../../docs/USER_COPY_STYLE.md)

Chord progression generator/player with notation rendering, style presets, and URL-shareable state.

## Core Responsibilities

- progression editing (`I–V–vi–IV` or symbol-based forms),
- key/time/style controls,
- playback scheduling + highlighting,
- score rendering.

## Important Modules

```text
src/chords/
  App.tsx
  components/
    ManualControls.tsx
    ChordScoreRenderer.tsx
  hooks/useUrlState.ts
  utils/
    playback/
    chordStyling.ts
    keySignature.ts
    keyTransposition.ts
```

## Address

A page opened without a song picks one at random and writes it into the address at once (`recordOpenedState`), so a copied link, a reload and Back all find that song. Back changes the music too when it is playing.

`VII` was a diminished chord until 2026-12-30 and is major now. A link with a `VII` carries `numerals=2`; one without it opens `VII` as `vii°`, so an old link sounds as it did.

## Shared Boundary Notes

Canonical theory/typing lives in `src/shared/music/**`. Import **`chordTheory`**, **`chordVoicing`**, and **`scoreTypes`** from shared directly; app adapter shims were removed.

## Playback Boundaries

- Shared primitives: lifecycle, transport/scheduler, instrument factory.
- Chords app owns progression semantics, highlight policy, and measure-boundary update behavior.

## Phone and tablet layout

At 980px and under, ranked per [`RESPONSIVE_DESIGN.md`](../../docs/RESPONSIVE_DESIGN.md) § Rank first, then lay out:

- **Sticky bar.** Play, Randomize, metronome and ⋯ (sound and volume, export), then tempo, key and meter (`ChordsSongStrip`). One row, or two at 640px and under. Each value's picker also has its dice and its lock, and a locked value shows a lock in the bar.
- **Customize** (in the header) opens the rest of the sidebar from the right: progression, measures per chord and styling. The bar's values are not repeated there.
- **The progression heads the score** as plain text, with a lock when it is locked. Change it in Customize.
- **The page scrolls**, not a box inside it, and the score follows playback in the page. Keep `overflow: auto` off everything between the score and the page.
- When the screen sets how many measures fit on a line, they stretch to fill it. If one measure's notes are wider than the line, the whole score is drawn smaller. Chord names keep their size.

`e2e/smoke/layout-heuristics-chords.spec.ts` checks the bar, the scroll and each folded tool.

## Tests

Primary unit tests live with utilities (e.g. `src/chords/utils/*.test.ts`).

Component tests cover renderer regressions:

- `src/chords/components/ChordScoreRenderer.test.tsx` guards 12/8 `one-per-beat`
  engraving so stray flag glyphs do not reappear.

Run:

```sh
npm test -- src/chords
```
