# Backlog

Open work only, checked against the code on 2026-12-30. Delete an item when it ships. Add one as
`- P2` plus a root cause label from [this list](CONTINUOUS_PROCESS_IMPROVEMENT.md), in a sentence or two. `#n` is
a pull request; "audit n" is a finding of the July 2026 Drive audit.

## Drive sync and saved data

- P1 `silent-durability-failure`: Safari can refuse a Stanza save, silently. Store audio in its own table (`stanzaDb.ts`) and say when a save fails.
- P1 `missing invariant`: Encore merges a both-edited song by newest row, and the dialog names only exercise answers. Journal, links and files on the older side go unmentioned (audit 1; `encoreRepertoireMerge.ts`).
- P1 `local-first-breach`: Gesture cannot make a pack without Google.
- P1: Stanza and Encore keep two stores of practice data. [Steps 3 to 5](design-explorations/stanza-encore-overlay-migration.md) remain.
- P2 `missing invariant`: seven merge files have no per-field policy, so a new field can vanish (audit 3; ledger in `mergePolicyEnumeratorGuardrails.test.ts`).
- P2: Lyrefly keeps the local cover, print spec, palette and final art even when Drive's is newer, and does not ask (audit 4; `lyreflyPackageFieldMerge.ts`).
- P2: Zine Box "Clear library" also deletes the comics on every other device; its confirm text says local files only (audit 5; `clearZineboxLocalData.ts`).
- P2: dissolving a Zine Box stack drops issues another device just added to it (audit 6; `zineboxDriveMerge.ts`).
- P2: re-linking a Gesture folder after an app-only delete brings back no photos, as their tombstones stay (audit 8; `linkPackFolder.ts`).
- P2 `test gap`: only Lyrefly checks an upload's size on Drive (audit 14).
- P2: Stanza never notices that its audio is gone from Drive, so it never uploads it again (audit 15; `stanzaDriveMainMediaSync.ts`).
- P2: Stanza trashes the old recording or stem once a new one uploads, without checking that the new one plays (audit 27).
- P2: restoring from history runs outside the sync lock (audit 17; `createLabsPortfolioDriveBackup.ts`, `useLabsPortfolioHistoryRecovery.ts`).
- P2: a push can start while a pull is in flight in the same tab; the write baseline limits the harm (audit 16).
- P2: Stanza reads a damaged practice overlay as "none", then overwrites it with no version check (audit 22; `stanzaPracticeOverlaySync.ts`).
- P2: a Lyrefly push does not stop when local has fewer pages than Drive, and history recovery covers the gallery only (audit 26).
- P2: deleting a Lyrefly page leaves its files on Drive, and the next download brings the page back.
- P2: Gesture's trash walk trusts the `drive.file` scope for nested folders it did not make, and its dedup allows the whole app folder (audits 19, 21). Share one `trashableRootIds` helper.
- P2: Encore dedup may match on name and size alone. Trash only md5 matches, and pin the folder argument in a test (audit 20; `driveDuplicateDetection.ts`).
- P2: Encore has no multi-tab lock (`withLabsDriveSyncLock`), and a 412 on push shows an error where other apps pull and retry.
- P2: do not turn on `VITE_ENCORE_SHARDED_SYNC`. Its pull replaces whole rows and deletes any the manifest lacks. Fix or remove `repertoireSharded.ts`.
- P2: a conflict choice is lost if another device saves while the dialog is open (#336).
- P2: Encore repertoire keeps its own `lastRemoteEtag`, not the shared write baseline (#336).
- P2 `test gap`: check in a signed-in tab that Google lets the browser read `Retry-After`. If not, every wait falls back to plain backoff.
- P3: after each silent pull the shared factory pushes, changed or not (audit 31). That push also saves edits made during a flush, whose change notice is dropped, so fix both together.
- P3: Drive requests have a concurrency cap but no rate limit (audit 32), and Encore thumbnail lookups do not share one in flight (audit 30).
- P3: exercise-run tombstones match by run id across all songs, safe only while ids are UUIDs (audit 7).
- P3: Encore recovery skips a performance that still exists but lost notes (audit 2; `encoreDataRecovery.ts`).
- P3: Gesture trashes photos before it records the tombstones (audit 13), and a change notice armed during a merge can fire after it (audit 33).
- P3: a conflicted silent pull costs one extra pull; history restore applies locally, then asks (#336).
- P3: an upload that Drive throttles looks stuck. Add a waiting state (#346).
- P3: a Lyrefly comic with no `project.json` on Drive blocks every push. Name it in the error.
- P3 `test gap`: the Originals fake Drive returns 404 for trashed files; real Drive serves them.
- P3: Lyrefly's file-version map lives in one localStorage entry. Move it to Dexie before 3,000 files.
- P3: Scales has no delete, and Lyrefly has no button for `deleteLyreflyProject()`. Scales needs tombstones first.

## Apps

- P2 `ux-journey-overload`: Maqam on a phone never shows staff and keyboard together (`src/maqam/CUJs.md`). The owner picks the layout.
- P2 `render-cascade`: the Encore song page and Performances re-render on every playback tick. Give `useEncoreMediaPlaybackHoverProps` a slow `isPlaying` slice; `PerformancesScreen` needs only the controls hook.
- P2: any Encore save rebuilds lists for the whole library, and no test uses a big one. Start with a 500-song fixture.
- P2 (owner): Encore opens on a table, not on what to do next, and scores each original by stage. Options: a front door, no row score, fewer default columns, Originals as its own app.
- P2 `wrong-io-tier`: Zine Studio keeps full pages as data URLs; use blobs.
- P2: Encore song page links and both bulk imports skip the owned-or-copy rule (ADR 0029). Also merge the upload wrappers, file-type lists and Drive URL parsers.
- P3: Encore's empty Performances screen is a help page, and empty Repertoire shows "Add song" twice.
- P3 (owner): Encore's Originals has no stated limits, "Spark It" (ADR 0012) was never built, and nobody has judged whether Wrapped earns its keep.
- P3: Zine Studio's BookReader prepares every page before it opens.
- P3 `main-thread-jank`: Stanza blocks for 60 to 80 ms at a time in playback (dev). Profile `vite preview` first.
- P3 `content-inaccuracy`: a person who reads notation should confirm Jins Sazkar's raised 2nd (`rastFamily.ts`).
- P3 `inferred-not-observed`: can Lyrefly use Drive's `thumbnailLink`? Test a private image, signed in.
- P3: chart playback still works out its position from three refs, and no test checks chord and drum bar lengths agree in every meter (`useChartChordPlayback.ts`, ADR 0025).

## Checks and process

- P1 `guardrail-coverage-gap`: make `e2e-prod-build` a required check in branch protection. #425 merged with it red.
- P2 `silent-wrong-answer`: `e2e-prod-build` closes its issue after one green run. Wait for two, like `liveSiteIssue.mjs`.
- P2: the nightly agent should group contrast faults by colour pair and ask once.
- P2 `guidance-bloat`: run all 12 [guidance scenarios](GUIDANCE_EVALS.md) before and after a big guidance change; only 7 have run.
- P3 `guardrail-coverage-gap`: derive the audio registry lists (`audioPatternRegistry.ts`) from code.
- P3 `guardrail-coverage-gap`: `check:page-load` cannot see downloads from other sites.
- P3 `heavy-page-ci-flake`: a Chords page hung for 25 s once (`chords-progression-playback.spec.ts`). If it returns, pause it and read the stack.
- P3 `test gap`: no visual test for Muscle (`e2e/routeRegistry.ts`), and `App.test.tsx` in cats and drums is mostly mocks.
- P3: `encore-library-interaction` broke its time limit once (2026-10-26). If again, measure it on `vite preview`.
- P3: nobody knows why the `lighthouse-nightly-reports` artifact went missing.
- P3: four audio smokes patch `AudioBufferSourceNode` their own way. Use `e2e/helpers/heardSounds.ts`.
- P3: guards never built: a render count for Encore's PerformancesScreen during playback, a lint against the combined `useEncoreMediaPlayback()` in lists, a coverage floor for Drive merge code, a hex colour ratchet, one shared `APP_DIRS` list, one shared playback stop token, no blocking frame-time budgets, a tag for prose-only rows in `AGENT_INVARIANTS.md`. CI's Vitest `--retry=1` hides flakes.

## Tech debt

- P2: move Stanza's Drive hook onto `createLabsPortfolioDriveBackup`, then Encore's sync.
- P3: split files when you next touch them: `StanzaWorkspace` (4,646 lines), Scales `SessionScreen`, Encore `LibraryScreen`, `PlaylistImportDialog`, `useSongPageMediaHub`, `PracticeExerciseFocusDialog`, `VexFlowRenderer` (one 1,000-line effect), `ScoreDisplay`, `DrumAccompaniment`, `speechBubbleLayout`, `vite.config.ts`, `appSharedThemes.css`.
- P3: ratchets to lower: React Compiler rules (617), [`!important`](CSS_IMPORTANT_AUDIT.md) (258), import cycles (`sharedModuleCycles.test.ts`).
- P3: remove the dead `piano` theme.
- P3: try `pdfjs-dist` 6, now that Node is 22.13 or newer.
- P3: `labs-session-bff` needs `@cloudflare/workers-types` 5.
- P3: the debug dock lacks a shortcut key, and `?debug` is lost on navigation (ADR 0026).

## Decided not to do

Reopen only if the trigger happens.

- PR preview deploys: a second regular contributor.
- License checks in CI: commercial use.
- Commit lint: a need for automatic changelogs.
- A blocking duplication gate: two bugs caused by duplicate code.
- Shrinking the knip ignore list: it hides a real find.
- Automated guidance evals: two skipped quarterly runs.
- An operation-log sync engine: sync asks a person more than about once a month.
- Lint for clipped Scrapboard emoji, cropped toolbar screenshots: the bug returns.
