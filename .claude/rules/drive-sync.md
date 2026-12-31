---
paths:
  - 'src/**/drive/**'
  - 'src/**/hooks/use*DriveBackup.ts'
  - 'src/**/hooks/use*DriveBackup.tsx'
  - 'src/encore/context/EncoreSyncContext.tsx'
---

<!-- AUTO-GENERATED from .agents/rules/drive-sync.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

> Read before you touch saving, Drive sync, merging, deleting, undo or backup in any app, or add a field that syncs. Guards against losing songs and journals

# Drive sync: never lose data

Read [`DRIVE_SYNC_DATA_LOSS_PREVENTION.md`](../../docs/DRIVE_SYNC_DATA_LOSS_PREVENTION.md) and skill `labs-drive-backup` first.

1. **Tombstones.** Every delete, or removal from a group, writes an envelope field that the merge filters by. Test: deleted here, still listed there, stays deleted.
2. **Undo snapshot** before each pull or merge (`snapshotBeforeMerge` or the factory). Never remove snapshots or recovery screens without a replacement.
3. **Never bypass `labsDriveAutoPushAllowed`.** An empty device pulls before it pushes.
4. **Files first, envelope last.** Upload blobs, then write `progress.json` or the repertoire JSON.
5. **Bulk import** calls `notify*LocalChange({ immediate: true })`.
6. **A delayed push** flushes when the page is hidden (`visibilitychange`) and on `pagehide`. On 412: pull, then rewrite.
7. **Conflicts** show what each side holds. Never let the last write win blindly on rich rows ([ADR 0019](../../docs/adr/0019-encore-non-destructive-sync-merge.md)).
8. **A new synced field** needs a merge test.
9. **A custom sync hook** keeps the 412 and flush handling of `createLabsPortfolioDriveBackup`.

Run the tests for what you touch: the app's `*DriveMerge.test.ts`; `useLabsDrivePortfolioAutoSync.test.ts` for shared auto-sync; `mergeThreeWay.test.ts`, `repertoireSyncCases.test.ts`, `repertoireSyncHistories.test.ts` and `encoreDataRecovery.test.ts` for Encore.

## Stanza

| Bytes          | Drive folder  | Link field            | Module                        |
| -------------- | ------------- | --------------------- | ----------------------------- |
| Mix layers     | `stem_audio/` | `stems[].driveFileId` | `stanzaDriveStemSync.ts`      |
| Main recording | `main_audio/` | `driveSourceFileId`   | `stanzaDriveMainMediaSync.ts` |

- Both need upload and download. A row with markers but no `localAudioBlob` and no `driveSourceFileId` is broken on every other device: never ship one.
- `flushDriveWrite` uploads both before it writes `progress.json` (song rows only, `stanzaDriveEnvelope.ts`).
- After every merge (auto-pull, conflict, undo restore), call `hydrateStanzaLibraryMainMediaFromDrive` and `hydrateStanzaLibraryStemsFromDrive`.
- A confirmed merge (`resolveConflictWithChoices`) marks the pull and patches the sync meta before it pushes.
- A local row that cannot play takes the remote `driveSourceFileId` (`resolveDriveSourceFileIdForMerge`).
- Run `stanzaDriveMainMediaSync`, `stanzaDriveStemSync` and `stanzaDriveMerge` tests.
