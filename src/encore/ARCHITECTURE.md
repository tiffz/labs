# Encore architecture

Model, Dexie, and Drive sync contracts. Product entry + ops: [`README.md`](README.md). Journeys: [`CUJs.md`](CUJs.md). Repo sync policy: [`docs/LOCAL_FIRST_SYNC.md`](../../docs/LOCAL_FIRST_SYNC.md).

## Module map

```mermaid
flowchart TB
  subgraph Providers
    undo[LabsUndoProvider]
    blocking[EncoreBlockingJobProvider]
    auth[EncoreAuthContext]
    library[EncoreLibraryContext]
    sync[EncoreSyncContext]
    actions[EncoreActionsContext]
  end
  subgraph Data
    db[(Dexie)]
    drive[Drive APIs]
  end
  undo --> blocking --> auth --> library --> sync --> actions
  library --> db
  actions --> db
  sync --> drive
```

Hash routes: [`routes/encoreAppHash.ts`](routes/encoreAppHash.ts) (`#/library`, `#/song/<id>`, `#/practice`, `#/share/<fileId>`, `#/originals`, …).

## Provider contracts

| Context           | Owns                                                                                                  |
| ----------------- | ----------------------------------------------------------------------------------------------------- |
| **Auth**          | Google token / allowlist / Spotify connect — `useEncoreAuth()`                                        |
| **Library**       | Dexie live queries; `songsHydrated`, `libraryReady`, `useEncoreSong(id)` → `loading \| missing \| ok` |
| **Sync**          | `syncState`, the open questions, `scheduleBackgroundSync`, `retryDriveSync`, `answerQuestions`        |
| **Actions**       | Every library change (`from`, `to`), through `db/libraryWrites.ts`, + undo + background sync          |
| **Blocking jobs** | Thin wrap of shared `LabsBlockingJobContext` — `withBlockingJob`                                      |

`EncoreContext` flattens the four for back-compat. Prefer slice hooks so Dexie writes do not re-render unrelated chrome.

## Sync

The library is one file on Drive, `repertoire_data.json`. Every device reads and writes it whole. Why it works this way: [ADR 0020](../../docs/adr/0020-silent-union-sync-row-conflicts-only.md), amendment of December 2026.

One pure function, [`mergeThreeWay`](drive/mergeThreeWay.ts), merges two versions given the version that both started from. The sync, every save from a screen, and undo use it. So all three keep what somebody else changed meanwhile.

### What is stored

On Drive: the file as older code knows it, plus `saves`. For each device, `saves` holds the number of its last save that the file contains.

On the device, in the one row of `libraryState`:

| What                                            | Field                                                   |
| ----------------------------------------------- | ------------------------------------------------------- |
| The last 10 versions that it sent or read       | `copies`: `saves`, the saves in it (`has`), when (`at`) |
| Their texts, and the older tables at last look  | `driveCopies`                                           |
| Whether older code has saved here since then    | `olderTables`                                           |
| Which of them Drive holds, and Drive's time     | `onDrive`                                               |
| Each open question: row, field, Drive's value   | `questions`                                             |
| Its random name, and the numbers that it knows  | `device`, `saves`                                       |
| The file and Google account they all belong to  | `fileId`, `account`                                     |
| Whether all is sent: for words like "Backed up" | `edits`, `sentEdits`, `syncedAt`                        |
| Deleted songs that are back: names to tell      | `kept`                                                  |

These change only in the transaction of the rows that they describe.

### One sync: `syncRepertoire`

1. **Look** at the file's version. If it has not moved, go on with 3.
2. **Merge.** Read the file. In one transaction, merge it into the rows here, store it as a copy, and record that Drive holds it. The base is the newest copy that the file contains: no number in the copy's `saves` is higher than the one in the file. Two copies that crossed can both be in the file; then the base is their merge. If another tab has recorded something else since step 1, look again.
3. **Send** when the rows differ from the copy that Drive holds. The file gets Drive's value for each field in question, and one more save of this device. It is stored as a copy first. A look comes right before the upload; if the file has moved, go back to 2.

Nobody has to notice a lost answer, a late upload, or two uploads that cross. The next file does not contain the save that went missing, so to its device the change is still a change.

If the file contains none of the copies, there is no base. That is so at the first sync, and for a new library file. Then `uniteWithFile` works out what Drive should hold: the newer copy of a row stands, and the exercises, answers and videos of both stay.

A file that older code wrote does not say what it contains. For each row the likely base is the last version that older code wrote, or else the oldest copy with that row. A device that has read no file by older code has no such base. Where nobody can tell a change from words that somebody took back, the app asks.

In another Google account this device starts as a new one. What it deleted before does not count there.

### What happens to a row

| One device          | Another device                                | Result                                                                                          |
| ------------------- | --------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| changes a field     | changes another field                         | both changes                                                                                    |
| changes a field     | changes the same field                        | a question, if a person fills that field ([`askable.ts`](drive/askable.ts)); else the later row |
| fills a field       | empties the same field                        | the filled one                                                                                  |
| deletes it          | leaves it alone                               | gone; the delete record stays                                                                   |
| deletes it          | changes it, or adds a performance of the song | stays, with its performances; the record goes                                                   |
| lacks it, no record | has it                                        | a fault lost it: it comes back, and the crash alarm counts it                                   |

Settings never ask. If two devices change the same setting, the one that syncs last wins that setting only.

An item of a list goes by its id: a video, a link, an exercise. A lyric line has none. It goes by its words, or by its place when somebody corrected words and moved no line.

**A question blocks nothing.** The row here keeps this device's value, and the file keeps Drive's. "Decide later" is what happens anyway. An answer counts only for the value that the dialog showed: if Drive's value has changed since, the app asks again.

### States

| `syncState` | When                                                                                                                          |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `idle`      | The last sync went well. The menu says "Backed up" only when nothing waits to be sent                                         |
| `syncing`   | A full sync runs                                                                                                              |
| `error`     | The last sync failed; `syncMessage` says why. Nothing is lost, the next one goes on                                           |
| `conflict`  | A dialog asks: `SyncConflictReviewDialog` about fields, `SyncAskDialog` about a file that nobody can read, or another account |
| `deferred`  | Something is open, and no dialog asks                                                                                         |

### When it syncs

| Call                       | When                                                                 | What                                           |
| -------------------------- | -------------------------------------------------------------------- | ---------------------------------------------- |
| `retryDriveSync()`         | "Retry sync" in the menu. The same sync runs after sign-in           | Library, then send and read originals; may ask |
| (by itself)                | The app is shown again after a minute, or the browser is back online | Library, then send originals; may ask          |
| `scheduleBackgroundSync()` | 500 ms after a save; at once when the tab hides                      | Library, then send originals; never asks       |

A question opens only while nobody types in a field and no other dialog is open. Until then the account menu says that something waits.

The first sync waits for **`libraryReady`**, and then until the page has painted (`afterPaint`). Syncs of one sign-in run one after the other. A sync stops before it writes when its token is no longer the current one.

## Dexie (`db/encoreDb.ts`)

Schema v8. The library has tables of its own since then: `librarySongs`, `libraryPerformances`, `librarySettings` (in code still `encoreDb.songs`, `.performances`, `.repertoireExtras`), `libraryState` and `driveCopies`. Older code keeps the old tables `songs`, `performances` and `repertoireExtras`. A higher version does not shut an open old tab out, and with one set of tables that tab would write old rows over newer ones. So an old tab, or the app after a rollback, is one more device that syncs through Drive. What it has changed comes over at the next start and in every sync, even if it calls it sent (`drive/olderCode.ts`).

Also here: `originals`, `originalTakeBlobs`, `syncMeta`, and `dirtySync` (`<kind>:<rowId>`), the push marks of originals and of the opt-in shards. A sync of the library must not touch the marks of kind `original`: an original without its mark is never sent. The originals pull removes a row only when it has a delete record (P0). The library itself needs no marks.

Every change to a song or a performance goes through [`db/libraryWrites.ts`](db/libraryWrites.ts) as `from` (the row as the screen showed it) and `to`. Only the sync itself, `drive/olderCode.ts` and the opt-in shards write those rows another way. One transaction merges the difference into the stored row and saves it with its clock and delete record. Undo takes the difference back the same way, and leaves what somebody has changed since.

## Drive modules

| Module                      | Role                                                                          |
| --------------------------- | ----------------------------------------------------------------------------- |
| `repertoireSync.ts`         | `syncRepertoire`: merges the library file, and is alone in writing it         |
| `mergeThreeWay.ts`          | The merge of two versions, given the one that both started from               |
| `askable.ts`                | Every field of a song and a performance: its name in a question, or none      |
| `openQuestions.ts`          | Ask, close and answer questions                                               |
| `repertoireLibraryMerge.ts` | The merge of whole libraries: row rules, the union without a base, last check |
| `repertoireWire.ts`         | The file: read, write, and the settings row                                   |
| `encoreRecoveryRunner.ts`   | Put lost rows back: sync, add, then the everyday save                         |
| `repertoireSharded.ts`      | Opt-in shards behind `VITE_ENCORE_SHARDED_SYNC`                               |
| `publicSnapshot.ts`         | `public_snapshot.json` publish + guest readability                            |
| `bootstrapFolders.ts`       | `Encore_App/` layout                                                          |
| `driveReorganize.ts`        | Dedup + tidy uploads (Account menu)                                           |

### Sharded layout (opt-in)

```
Encore_App/
  repertoire_data.json          # legacy; still written during soak
  repertoire/
    manifest.json
    song/<id>.json
    performance/<id>.json
    extras/default.json
```

Writes: push marks → `pushDirtyShards` + manifest → the one file as safety net. Pulls: `pullChangedShards` by manifest `updatedAt`. Migration idempotent via `syncMeta.shardedMigratedAt`. Merges and questions still use the one file.

**QA before shipping sync changes:** smoke flag off and on (`VITE_ENCORE_SHARDED_SYNC`). Cold load, edit song, add performance, optional two-tab conflict. Note modes exercised in the PR.

## Media model

Songs: `referenceLinks` / `backingLinks` as `EncoreMediaLink[]` — mutate via [`repertoire/songMediaLinks.ts`](repertoire/songMediaLinks.ts). Legacy `spotifyTrackId` / `youtubeVideoId` mirrored by helpers. Performances: `videos[]` + `primaryVideoId` (`performanceVideoModel`). Practice Listen↔Play DnD: `practiceResourceOrder.ts` + rule `encore-practice-resource-dnd.mdc`.

## Client performance (list tabs)

Keep-alive tabs in `EncoreMainShell` (`display: none` when inactive). Gate heavy work with `listActive` / `heavyListTabActive`. Frozen tab bodies: `useEncoreTabFrozenSnapshot`. Prefer slice hooks over `useEncore()`. Media: control plane vs transport contexts so `timeupdate` does not re-render grids. Rule: `encore-list-tab-performance.mdc`. Budgets: [`CUJs.md`](CUJs.md) CUJ-001.

MRT: stable row/cell `sx`, debounced search, accurate `columns` memo deps; virtualization defaults in `encoreMrtTableDefaults.ts`. Offscreen Drive thumbs: `useEncoreInViewport`.

## Cross-cutting

- Long jobs → `withBlockingJob`; `{ silent: true }` for background sync
- Undo → `pushUndo` from Actions (not Drive sync / OAuth)
- Library writes → `db/libraryWrites.ts`, and from a screen through Actions (keeps clock, delete record, undo and push together). An editor that stays open follows its stored row: `useSongDraft`. Background jobs use `updateLibraryRows`
- Drive HTTP → `driveFetch` helpers (retry/backoff)

## Tests

| Concern        | Tests                                                                                                      |
| -------------- | ---------------------------------------------------------------------------------------------------------- |
| Sync           | `drive/repertoireSyncCases.test.ts` (known losses by name), `drive/repertoireSyncLastCheck.test.ts`        |
| Many devices   | `drive/repertoireSyncHistories.test.ts` (random histories; `ENCORE_SYNC_SOAK=1` for thousands)             |
| Merge          | `drive/mergeThreeWay.test.ts`                                                                              |
| When it syncs  | `context/EncoreSyncContext.test.tsx`                                                                       |
| Library writes | `db/libraryWrites.test.ts`, `context/EncoreActionsContext.test.tsx`                                        |
| Open editors   | `hooks/songDraft.test.ts`, `components/EncoreMainShell.test.tsx` (the real screens beside a second device) |
| Recovery       | `drive/encoreRecoveryRunner.test.ts`, `drive/encoreDataRecovery.test.ts`                                   |
| Sharded        | `drive/repertoireSharded.test.ts`                                                                          |
| Snapshot       | `drive/publicSnapshot*.test.ts`                                                                            |
| Dexie          | `db/encoreDb.test.ts`                                                                                      |
| Import         | `import/*.test.ts`                                                                                         |
| Media links    | `repertoire/songMediaLinks.test.ts`                                                                        |
