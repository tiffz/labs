# Backlog

Open work only, checked against the code on 2026-12-31. Delete an item when it ships. Add one as
`- P2` plus a root cause label from [this list](CONTINUOUS_PROCESS_IMPROVEMENT.md), in a sentence or two. `#n` is
a pull request; "audit n" is a finding of the July 2026 Drive audit.

## Can lose saved data

Every known way to lose something a person saved, with the month it was found.

- P2: Stanza keeps a song's audio in the same row as its sections, so when Safari refuses the audio, an edit is refused with it. The app says so now. Store audio in its own table (`stanzaDb.ts`). (December 2026)
- P2 `silent-durability-failure`: Lyrefly, the Gesture Room and Encore lose the last words when the tab closes within half a second of typing. Stanza's note in localStorage never does; Encore already saves once the page hides (`useSongDraft.ts`). (December 2026)
- P2: when one device rewrites a Lyrefly comic's notes, another can keep the old text, as a pull stamps the clock (`lyreflyLocalData.ts`). (December 2026)
- P2: two devices that set drum patterns on two sections of one Stanza song at once keep only one, and a deleted section returns if the other device then edits sections. (December 2026)
- P2 `missing invariant`: seven Drive merge files have no rule per field, so a new field can vanish in a merge (list in `mergePolicyEnumeratorGuardrails.test.ts`). (July 2026, audit 3)
- P2: Lyrefly keeps this device's cover, print spec, palette and final art even when Drive's are newer, and does not ask (`lyreflyPackageFieldMerge.ts`). (July 2026, audit 4)
- P2: Zine Box's "Clear library" debug button also deletes backed-up comics on every other device. Its confirm text says local files only (`clearZineboxLocalData.ts`). (July 2026, audit 5)
- P2: dissolving a Zine Box stack drops issues another device just added to it (`zineboxDriveMerge.ts`). (July 2026, audit 6)
- P3: linking a Gesture folder again does not bring back the draw history that "App only" removed (`gestureDeleteCollection.ts`). Its photos do come back. (December 2026)
- P2: deleting a Gesture collection with its photos trashes the whole Drive folder, so files the owner check held back go too (`gestureDeleteCollection.ts`). (July 2026, audit 19)
- P2: Encore's duplicate cleanup still points every link at one file when files match on name, size and type but have no md5. It no longer trashes the others (`buildDuplicateReplacementMap`). (July 2026, audit 20)
- P2: Stanza never notices that a song's audio is gone from Drive, so it never uploads it again (`stanzaDriveMainMediaSync.ts`). (July 2026, audit 15)
- P2: Stanza trashes the old recording or stem on Drive once a new one uploads. It checks the new one's size, not that it plays. (July 2026, audit 27)
- P2: restoring from Drive history runs outside the sync lock, so a sync at the same time can undo either one (`createLabsPortfolioDriveBackup.ts`, `useLabsPortfolioHistoryRecovery.ts`). (July 2026, audit 17)
- P2: Stanza reads a damaged practice overlay as "none", then overwrites it with no version check (`stanzaPracticeOverlaySync.ts`). (July 2026, audit 22)
- P2: a Lyrefly push does not stop when this device has fewer pages than Drive, and history recovery covers the gallery only. (July 2026, audit 26)
- P2: do not turn on `VITE_ENCORE_SHARDED_SYNC`. Its pull replaces whole rows and deletes any the manifest lacks. Fix or remove `repertoireSharded.ts`. (July 2026)
- P2: a "keep mine" choice in a sync conflict is lost if another device saves while the dialog is open. Stanza does not ask again then. (December 2026, #336)
- P3: two devices that already hold different tempos for one Stanza song each keep their own, and each sync writes its own over the other's on Drive, until one is set again (`stanzaSongMetadataMerge.ts`). A question would settle it. (December 2026)
- P3: a Zine Box comic that you delete and bring back can lose its stack. (December 2026)
- P3: Encore recovery skips a performance that still exists but lost notes (`encoreDataRecovery.ts`). (July 2026, audit 2)
- P3: Encore matches deleted exercise runs by run id across all songs, safe only while ids are UUIDs. (July 2026, audit 7)

## Drive sync and saved data

What can lose data is in the list above.

- P1 `local-first-breach`: Gesture cannot make a pack without Google.
- P1: Stanza and Encore keep two stores of practice data. [Steps 3 to 5](design-explorations/stanza-encore-overlay-migration.md) remain.
- P2: a Lyrefly comic with no `project.json` on Drive blocks every push. The error now names it, but points to a "Replace Drive with this device" button that no screen has.
- P2: a deleted Lyrefly page comes back if Drive or another device still lists it, as page lists only add up. Its files also stay on Drive.
- P2: a push can start while a pull is in flight in the same tab; the write baseline limits the harm (audit 16).
- P2 `test gap`: check in a signed-in tab that Google lets the browser read `Retry-After`. If not, every wait falls back to plain backoff.
- P3: after each silent pull the shared factory pushes, changed or not (audit 31). That push also saves edits made during a flush, whose change notice is dropped, so fix both together.
- P3: Drive requests have a concurrency cap but no rate limit (audit 32), and Encore thumbnail lookups do not share one in flight (audit 30).
- P3: sending Encore's originals starts from zero when it takes over two minutes, and leaves double files on Drive. Tried, and it works: 20 at a time, each batch with its own manifest (`originalsSharded.ts`).
- P3: Gesture trashes photos before it records the delete marks (audit 13), and a change notice armed during a merge can fire after it (audit 33).
- P3: a conflicted silent pull costs one extra pull; history restore applies locally, then asks (#336).
- P3: only Gesture and Encore's performance editor say when Drive makes an upload wait. Elsewhere it looks stuck.
- P3: Lyrefly's file-version map lives in one localStorage entry. Move it to Dexie before 3,000 files.
- P3: Scales has no delete, and Lyrefly has no button for `deleteLyreflyProject()`. Scales needs delete marks first.

## Apps

- P2 `ux-journey-overload`: Maqam on a phone never shows staff and keyboard together (`src/maqam/CUJs.md`). The owner picks the layout.
- P2 `render-cascade`: the Encore song page and Performances re-render on every playback tick. Give `useEncoreMediaPlaybackHoverProps` a slow `isPlaying` slice; `PerformancesScreen` needs only the controls hook.
- P2: any Encore save rebuilds lists for the whole library, and no test uses a big one. Start with a 500-song fixture.
- P2 (owner): Encore opens on a table, not on what to do next, and scores each original by stage. Options: a front door, no row score, fewer default columns, Originals as its own app.
- P2: Encore can start the clicks without the first chord when the page stalls for 200 ms right after Play. Queue click 1, the chord, then the other clicks. `encore-originals-chord-paint.spec.ts:22` fails now and then because of it.
- P2: Stanza's beat 1 may sound 80 to 95 ms before the music of a local file. Measured on Linux only, so measure it on a Mac first.
- P2 `wrong-io-tier`: Zine Studio keeps full pages as data URLs; use blobs.
- P2: Encore song page links and both bulk imports skip the owned-or-copy rule (ADR 0029). Also merge the upload wrappers, file-type lists and Drive URL parsers.
- P3: Encore's empty Performances screen is a help page.
- P3: Encore's words: some 25 places can show a raw "Failed to fetch" (use `plainWords` in `EncoreSyncContext.tsx`), and deleting an original says "This cannot be undone.", which is wrong (`OriginalSongPage.tsx`).
- P3: Encore has no undo button on a phone, only the line after a delete. Offline, a page never opened before stays blank and does not say why.
- P3: the Gesture Room has two muted text colours, `#595650` and `#6f6c65`. Keep one.
- P3 (owner): Encore's Originals has no stated limits, "Spark It" (ADR 0012) was never built, and nobody has judged whether Wrapped earns its keep.
- P3: Zine Studio's BookReader prepares every page before it opens.
- P3 `main-thread-jank`: Stanza blocks for 60 to 80 ms at a time in playback (dev). Profile `vite preview` first.
- P3 `content-inaccuracy`: a person who reads notation should confirm Jins Sazkar's raised 2nd (`rastFamily.ts`).
- P3 `inferred-not-observed`: can Lyrefly use Drive's `thumbnailLink`? Test a private image, signed in.
- P3: chart playback still works out its position from three refs, and no test checks chord and drum bar lengths agree in every meter (`useChartChordPlayback.ts`, ADR 0025).

## Checks and process

- P3 `guardrail-coverage-gap`: `check:page-load` cannot see downloads from other sites.
- P3 `heavy-page-ci-flake`: a Chords page hung for 25 s once (`chords-progression-playback.spec.ts`). If it returns, pause it and read the stack.
- P3 `test gap`: no visual test for Muscle (`e2e/routeRegistry.ts`), and `App.test.tsx` in cats and drums is mostly mocks.
- P3: `encore-library-interaction` broke its time limit once (2026-10-26). If again, measure it on `vite preview`.
- P3: nobody knows why the `lighthouse-nightly-reports` artifact went missing.
- P3: guards never built: a render count for Encore's PerformancesScreen during playback, a lint against the combined `useEncoreMediaPlayback()` in lists, a coverage floor for Drive merge code, a hex colour ratchet, one shared playback stop token, no blocking frame-time budgets, a tag for prose-only rows in `AGENT_INVARIANTS.md`. CI's Vitest `--retry=1` hides flakes.

## Tech debt

- P2: move Stanza's Drive hook onto `createLabsPortfolioDriveBackup`.
- P3: split files when you next touch them: `StanzaWorkspace` (4,646 lines), Scales `SessionScreen`, Encore `LibraryScreen`, `PlaylistImportDialog`, `useSongPageMediaHub`, `PracticeExerciseFocusDialog`, `VexFlowRenderer` (one 1,000-line effect), `ScoreDisplay`, `DrumAccompaniment`, `speechBubbleLayout`, `vite.config.ts`, `appSharedThemes.css`.
- P3: ratchets to lower: React Compiler rules (617), [`!important`](CSS_IMPORTANT_AUDIT.md) (253), import cycles (`sharedModuleCycles.test.ts`).
- P3: remove the dead `piano` theme.
- P3: `labs-session-bff` needs `@cloudflare/workers-types` 5.
- P3: the debug dock lacks a shortcut key, and `?debug` is lost on navigation (ADR 0026).

## Decided not to do

Dropped ideas go here, each with the trigger that would reopen it: `- Idea: trigger.`

- PR preview deploys: a second regular contributor.
- Commit lint: a need for automatic changelogs.
- A blocking duplication gate: two bugs caused by duplicate code.
- Shrinking the knip ignore list: it hides a real find.
- An operation-log sync engine: sync asks a person more than about once a month.
- Lint for clipped Scrapboard emoji, cropped toolbar screenshots: the bug returns.
