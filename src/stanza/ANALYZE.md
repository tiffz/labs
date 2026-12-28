# Stanza — optional Analyze (tempo / sections)

UX contract for optional upload analysis (tempo, section suggestions). Product surface: Stanza only (Find the Beat was subsumed — ADR 0013).

## Scope

- Analysis runs on **uploaded audio** in Stanza; not a standalone app. A YouTube song gets **tempo only**, by
  listening to the shared tab (beta, `listen/`; [ADR 0005](../../docs/adr/0005-shared-find-the-beat-analyzer.md)).
- Shared algorithms live in **`src/shared/beat/**`** — see [`src/shared/beat/TEST_MATRIX.md`](../shared/beat/TEST_MATRIX.md).
- Beat library import/migration: [`import/BEAT_MIGRATION.md`](import/BEAT_MIGRATION.md).

## Agent pointers

- Tempo/octave regressions: update TEST_MATRIX + run `ioiTempoHint.test.ts`.
- Scope rule: [`.cursor/rules/beat-analysis-scope.mdc`](../../.cursor/rules/beat-analysis-scope.mdc).
- Do not reintroduce `src/beat/` app routes.

## Beat 1 anchor (phase vs BPM)

Essentia can return **correct BPM** while **`beats[0]` is seconds late** (wrong grid phase). Stanza calibration must anchor Beat 1 near **music start**, not blindly at the first Essentia beat:

- **`resolveBeatOneAnchorTime()`** (`src/shared/audio/downbeatAlignment.ts`) — re-phases a late first beat toward detected music start.
- **`offset`** for playback = `beats[0] - musicStartTime` after realignment (do not double-add `musicStartTime + offset` when both are absolute).
- Whole-song and section analysis share **`beatOneAnchorMediaTime()`** (`wholeSongBeatAnalysis.ts`).

Regression: `downbeatAlignment.test.ts`, `wholeSongBeatAnalysis.test.ts`.

## Tempo precision (hundredths, not whole BPM)

A metronome over a whole recording needs the tempo to **0.01 BPM**. 89.82 read as 89 drifts 0.8 beats
a minute: the tempo sounds right and no Beat 1 offset lines up anywhere, because none can.

- **Steady songs:** `fitSteadyBeatGrid()` (`src/shared/beat/beatGridFit.ts`) fits one straight line
  through the tracker's beat ticks. Its slope is the tempo, its intercept the phase. The opening-onset
  heuristics still choose _which_ beat is 1, but Beat 1 stays on the fitted grid.
- **Unsteady songs** (fit returns `null`): the old ensemble path runs unchanged.
- **Stanza keeps the hundredths:** `roundStanzaBpm()`, `calibrationFromBeatAnalysis()`, and
  `BpmInput fractionDigits={2}`. Do not reintroduce `Math.round(bpm)` on this path.
- MIREX Accuracy1 (±4%) cannot see this class: 89 vs 89.82 is 0.9% and scores as correct.

## Fixing Beat 1 by hand: the beat lane

When detection picks the wrong Beat 1, the user fixes it in **`StanzaBeatLane`**, a strip under the
section track that shows two bars either side of the playhead. It appears only with the metronome on.

- **Drag** the grid, **arrow keys** nudge 10 ms (**Shift** = one beat), **Beat 1 here** puts a
  downbeat on the playhead. Each gesture saves once, so one undo reverts it.
- It edits whichever calibration made the playing grid: the section's override, else the song's.
  Moving Beat 1 keeps the calibration's `source`, so a detected tempo stays "detected".
- **Beat 1 not set** (`beatOneUnset`): listening finds the beat, not which one is 1. Every beat then looks and
  sounds alike until the user presses **Beat 1 here**. A press on a listened song snaps to the nearest beat.
- **Check the click** (`listen/StanzaBeatCheck.tsx`, YouTube): lowers the video to 30% and offers one-press fixes.
- **Phase meter** (local uploads): onsets from ±16 beats folded onto one beat. In phase, the peak sits
  on the line. One frame of a dense mix hides the beat (a third of strong onsets fall on one); the
  fold shows it about 3× above the floor. Math: `src/stanza/utils/stanzaBeatLane.ts`.
- The workspace plays the rail's **live** timing, not the saved one. The rail re-sends it whenever
  the saved calibration changes, or a save from elsewhere (undo, the lane) moves the field but not
  the click. Smoke: `e2e/smoke/stanza-beat-lane.spec.ts`.

## Related

- [`README.md`](README.md) — product overview
- [`LAYOUT.md`](LAYOUT.md) — viewer shell (separate from Analyze)
