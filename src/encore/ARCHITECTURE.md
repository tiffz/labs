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
| **Sync**          | `syncState`, conflict analysis, `scheduleBackgroundSync`, `resolveConflictWithChoices`                |
| **Actions**       | Every library change, through `db/libraryWrites.ts`, + undo + trigger background sync                 |
| **Blocking jobs** | Thin wrap of shared `LabsBlockingJobContext` — `withBlockingJob`                                      |

`EncoreContext` flattens the four for back-compat. Prefer slice hooks so Dexie writes do not re-render unrelated chrome.

## Sync state machine

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Pulling: remoteNewer
  Idle --> Pushing: localDirty
  Idle --> AutoMerge: bothEdited empty
  Idle --> Conflict: bothEdited nonempty
  Idle --> Pushing: scheduleBackgroundSync
  AutoMerge --> Idle
  Conflict --> Idle: per-row choices
  Conflict --> Deferred: decide later
  Pushing --> Deferred: bothEdited nonempty
  Deferred --> Conflict: next full sync
  Pulling --> Failed: Drive error
  Pushing --> Failed: Drive error
  Failed --> Idle: runSync retry
```

`syncMeta` (id `'default'`): `lastRemoteModified` (the version of the library file that this device holds), `lastSyncedLocalMaxUpdatedAt`, sharded bookkeeping. Local clock: `maxRepertoireClock` in [`drive/repertoireWire.ts`](drive/repertoireWire.ts).

The library is one file that every device reads and writes whole. The rules that keep a change from staying behind on one device are at the top of [`repertoireSync.ts`](drive/repertoireSync.ts); what protects the data when two devices write in the same moment is in [`DRIVE_SYNC_DATA_LOSS_PREVENTION.md`](../../docs/DRIVE_SYNC_DATA_LOSS_PREVENTION.md) (††).

### Conflict rules

`analyzeRepertoireConflict` → `localOnly` / `remoteOnly` / `bothEdited` ([`repertoireConflictAnalysis.ts`](drive/repertoireConflictAnalysis.ts)):

- **`bothEdited.length === 0`** — silent merge by `updatedAt` + push; snackbar via `lastSilentMerge`
- **else** — `SyncConflictReviewDialog` (per-row Keep device / Use Drive). Content-aware merge: ADR [0019](../../docs/adr/0019-encore-non-destructive-sync-merge.md), [`encoreRepertoireMerge.ts`](drive/encoreRepertoireMerge.ts)

### `runSync` vs `scheduleBackgroundSync`

| API                        | When                                                           | Job                                 |
| -------------------------- | -------------------------------------------------------------- | ----------------------------------- |
| `runSync()`                | Sign-in / token restore (after `libraryReady` + paint) / retry | Silent blocking job                 |
| `scheduleBackgroundSync()` | After local writes                                             | 500 ms debounce, serialized, silent |

Auto-sync waits for **`libraryReady`**, then two rAF ticks, before Drive I/O.

## Dexie (`db/encoreDb.ts`)

Schema v7: `songs`, `performances`, `originals`, `originalTakeBlobs`, `syncMeta`, `repertoireExtras`, **`dirtySync`** (`<kind>:<rowId>`). Library changes → [`db/libraryWrites.ts`](db/libraryWrites.ts), which saves the row with its new clock, push mark and delete record in one transaction; undo is a change like any other. A mark goes when this device has seen the row on Drive. The sharded pusher drains via `takeDirtyRows` / `clearDirtyRows`. The repertoire pull/merge clears via **`clearRepertoireDirtyRows`**, never a blanket `dirtySync.clear()` — the blanket call dropped `kind: 'original'` push intent and the originals pull then deleted the unpushed row (P0).

## Drive modules

| Module                          | Role                                                                        |
| ------------------------------- | --------------------------------------------------------------------------- |
| `repertoireWire.ts`             | Monolithic JSON schema + merge helpers                                      |
| `repertoireSync.ts`             | Full sync, everyday save, conflict choices: every write of the library file |
| `repertoireLibraryMerge.ts`     | Merge this device with Drive's copy, and what Drive still lacks             |
| `repertoireConflictAnalysis.ts` | Which rows changed here, on Drive, or on both sides                         |
| `encoreRecoveryRunner.ts`       | Put lost rows back: pull, add, then the everyday save                       |
| `repertoireSharded.ts`          | Opt-in shards behind `VITE_ENCORE_SHARDED_SYNC`                             |
| `encoreRepertoireMerge.ts`      | Content-aware row merge (filled beats empty)                                |
| `publicSnapshot.ts`             | `public_snapshot.json` publish + guest readability                          |
| `bootstrapFolders.ts`           | `Encore_App/` layout                                                        |
| `driveReorganize.ts`            | Dedup + tidy uploads (Account menu)                                         |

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

Writes: push marks → `pushDirtyShards` + manifest → legacy monolithic push as safety net. Pulls: `pullChangedShards` by manifest `updatedAt`. Migration idempotent via `syncMeta.shardedMigratedAt`. Conflict analysis still uses monolithic file during soak.

**QA before shipping sync changes:** smoke flag off and on (`VITE_ENCORE_SHARDED_SYNC`). Cold load, edit song, add performance, optional two-tab conflict. Note modes exercised in the PR.

## Media model

Songs: `referenceLinks` / `backingLinks` as `EncoreMediaLink[]` — mutate via [`repertoire/songMediaLinks.ts`](repertoire/songMediaLinks.ts). Legacy `spotifyTrackId` / `youtubeVideoId` mirrored by helpers. Performances: `videos[]` + `primaryVideoId` (`performanceVideoModel`). Practice Listen↔Play DnD: `practiceResourceOrder.ts` + rule `encore-practice-resource-dnd.mdc`.

## Client performance (list tabs)

Keep-alive tabs in `EncoreMainShell` (`display: none` when inactive). Gate heavy work with `listActive` / `heavyListTabActive`. Frozen tab bodies: `useEncoreTabFrozenSnapshot`. Prefer slice hooks over `useEncore()`. Media: control plane vs transport contexts so `timeupdate` does not re-render grids. Rule: `encore-list-tab-performance.mdc`. Budgets: [`CUJs.md`](CUJs.md) CUJ-001.

MRT: stable row/cell `sx`, debounced search, accurate `columns` memo deps; virtualization defaults in `encoreMrtTableDefaults.ts`. Offscreen Drive thumbs: `useEncoreInViewport`.

## Cross-cutting

- Long jobs → `withBlockingJob`; `{ silent: true }` for background sync
- Undo → `pushUndo` from Actions (not Drive sync / OAuth)
- Library writes → `db/libraryWrites.ts`, and from a screen through Actions (keeps clock, push mark, delete record, undo and push together). The account menu's tidy-up (`driveReorganize.ts` and what it calls) still writes rows itself
- Drive HTTP → `driveFetch` helpers (retry/backoff)

## Tests

| Concern        | Tests                                                                                                                               |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Sync           | `drive/repertoireSync.test.ts`, `drive/repertoireSyncCases.test.ts` (known losses by name), `drive/repertoireSyncLastCheck.test.ts` |
| Two devices    | `drive/repertoireSyncHistories.test.ts` (random histories; `ENCORE_SYNC_SOAK=1` for all of them)                                    |
| When it syncs  | `context/EncoreSyncContext.test.tsx`                                                                                                |
| Library writes | `db/libraryWrites.test.ts`, `context/EncoreActionsContext.test.tsx` (each action and its undo reach the other device)               |
| Recovery       | `drive/encoreRecoveryRunner.test.ts`, `drive/encoreDataRecovery.test.ts`                                                            |
| Sharded        | `drive/repertoireSharded.test.ts`                                                                                                   |
| Merge          | `drive/encoreRepertoireMerge.test.ts` (and related)                                                                                 |
| Snapshot       | `drive/publicSnapshot*.test.ts`                                                                                                     |
| Dexie          | `db/encoreDb.test.ts`                                                                                                               |
| Import         | `import/*.test.ts`                                                                                                                  |
| Media links    | `repertoire/songMediaLinks.test.ts`                                                                                                 |
