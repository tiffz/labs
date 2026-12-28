# ADR 0005: Shared Find-the-Beat analyzer (Essentia pipeline)

## Status

Accepted (updated 2026-12 — YouTube by listening; updated 2026-05 — Find the Beat app removed; see [ADR 0013](./0013-stanza-subsumes-find-the-beat.md))

## Context

Find the Beat originally implemented tempo and beat-grid analysis using Essentia.js (RhythmExtractor2013, ensemble tempo, gap resync, and related helpers). Stanza needs the **same** analysis for optional **per-section** metronome calibration on **locally uploaded** audio.

Import-boundary rules forbid `src/stanza/**` from importing app-local code from other micro-apps. A second, lighter `analyzeBeat` already existed under `src/shared/audio/beatAnalyzer.ts` for Piano; it is not interchangeable with the full Find-the-Beat pipeline.

## Decision

1. Move the **full** Find-the-Beat analyzer implementation and its direct tempo/onset dependencies into `src/shared/beat/**` (alongside existing `src/shared/beat/analysis/onsets.ts`).
2. Expose a single **Essentia WASM singleton** in `src/shared/beat/essentiaSingleton.ts`. Consumers that only need Essentia (Piano chroma, experimental beat detectors) import `getEssentia` from there instead of duplicating WASM bootstrapping.
3. Stanza calls a small **segment helper** (`slice` decoded audio to the section window, run `analyzeBeat` on the slice, map `offset` back to absolute media time). Analysis needs an `AudioBuffer`. An upload decodes to one. A YouTube song has none, so the user shares the tab and Stanza records its sound into one: see **YouTube, by listening** below.

### YouTube, by listening (added 2026-12, beta)

- **How:** `getDisplayMedia` for the current tab, in desktop Chrome and Edge only. No other browser gives a page its own tab's sound. Everywhere else, tap tempo stays the way.
- **Privacy:** the user starts it and the browser asks each time. The sound stays in memory, is never saved or sent, and is dropped when listening ends. Sharing also grants the picture, which Stanza never reads.
- **No answer beats a wrong one:** Stanza fits a silent grid, then scores it on 10 s of music it kept back. It answers only if the grid holds. An audible test click would hear itself and always agree.
- **The ear decides:** every answer goes to "Does the click line up?". On 32 recordings heard from two places, 4 gave two different tempos.
- **Saved as** `source: 'analysis'`, with `beatOneUnset: true` until the user says which beat is 1.

**Rejected:** fetching YouTube's audio on a server (its terms forbid it), the microphone (speaker and room noise; may come later), and a tempo database lookup (no beat position, and wrong versions).

## Consequences

- Essentia is initialized once per page load when any feature touches `getEssentia` (Stanza segment analysis, Piano, experimental detectors).
- Changes to tempo detection affect Stanza Analyze and shared regression tests under `src/shared/beat/**`.
- `src/shared/beat/**` must not import app code (`stanza`, removed apps, etc.); only `src/shared/**` and packages.

## Links

- [`src/shared/beat/findTheBeatAnalyzer.ts`](../../src/shared/beat/findTheBeatAnalyzer.ts)
- [`src/shared/beat/essentiaSingleton.ts`](../../src/shared/beat/essentiaSingleton.ts)
- [`src/stanza/db/stanzaDb.ts`](../../src/stanza/db/stanzaDb.ts) (per-section metronome storage)
- [ADR 0013 — Stanza subsumes Find the Beat](./0013-stanza-subsumes-find-the-beat.md)
