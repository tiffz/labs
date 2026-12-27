# Words — agent context

Nested **`AGENTS.md`** for Words. Root policy: [`../../AGENTS.md`](../../AGENTS.md).

## Start here

1. [`README.md`](README.md) — sections, prosody, playback integration.
2. **Shared UI:** [`../shared/SHARED_UI_CONVENTIONS.md`](../shared/SHARED_UI_CONVENTIONS.md) § Playback field selects — use `PlaybackSoundSelect`, `BpmInput`, `ChordStyleInput`, `ChordProgressionInput` with matching `appearance`. **Chrome UI reference app:** [`docs/CHROME_UI_CONTRACT.md`](../../docs/CHROME_UI_CONTRACT.md). **Menu a11y:** [`docs/A11Y_MENU_PATTERNS.md`](../../docs/A11Y_MENU_PATTERNS.md) — `useLabsDisclosureMenu`, focus on open, no clipped focus rings on split buttons.
3. **Copy:** [`../docs/USER_COPY_STYLE.md`](../../docs/USER_COPY_STYLE.md).
4. **Catalog:** `/ui/` — search before building a new control.

## Pitfalls

- **Dictionary:** it loads after first paint. Never generate a rhythm while `lyricsAwaitDictionary(lyrics)` is true: an unknown word gets a guess that looks like an answer. Change a default lyric → update `utils/defaultSongPronunciations.ts` (a test fails until you do).
- **Links:** a song lives in its link. Read one only through `readWordsLink`, and reset a song's templates only from a control, never from an effect: an effect cannot tell a link from a person. `App.links.test.tsx` runs the whole app on each link format.
- **Undo:** wrap in `LabsUndoProvider` (`main.tsx`); route section mutations through `useWordsSectionsState` (`applySectionsChange` / `applyDocumentChange`). Undo/redo are **hotkey-only** (no header buttons); document in `wordsKeyboardShortcutSections()`. See [`../shared/undo/README.md`](../shared/undo/README.md) and [`../shared/keyboardShortcuts/`](../shared/keyboardShortcuts/).
- **Playback / notation:** `.cursor/rules/playback-ui-regressions.mdc` + skill `labs-playback-bugfix` (do not duplicate cross-app playback rules here).
- **Words-specific:** routes through shared drums stack — extend in-app for lyric/section semantics only; do not fork scheduling/lifecycle.
- **Notation redraw:** drawing a score is the costliest thing Words does. It redraws only when its own data or width changes, so keep the playback position out of the score's data (`buildNotationSectionScores` vs `placePlaybackInSections`) and give its props stable defaults. After a redraw, light the position again in the same effect (`lightPosition` in `VexLyricScore`). `e2e/smoke/words-score-redraw.spec.ts` counts redraws.

## Tests

- Unit: `npm test -- src/words`
- Playback UI: `e2e/playback-ui-regressions.spec.ts`
