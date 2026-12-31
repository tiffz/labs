# ADR 0020: Silent union sync — prompt only for true row-level conflicts

## Status

Accepted (July 2026). Amended for Encore in December 2026, see below.

## Amendment for Encore (December 2026): merge from a version that both sides know

The policy stays: merge in silence, and ask only about what two devices changed. What is new is how Encore
knows that, and that it asks about one field, not about a whole row.

**What was wrong.** Encore compared clocks. The newer row won whole, and "changed since the last sync" was a
time. But clocks are wrong, answers from Drive get lost, and two uploads cross. An open editor wrote its old
copy of a song over a newer one, and so did undo. A checker played 1,500 random histories of two devices
with clocks up to 26 hours apart: the code of that time lost or changed something in 333, and in 151 with
equal clocks.

**Decision.**

1. **The file says what it contains.** Its new field `saves` holds, for each device, the number of the last
   save in it. A device keeps the last 10 versions that it sent or read. The newest one that the file
   contains is the base of the merge.
2. **One three-way merge** (`mergeThreeWay`) for the sync, for every save from a screen, and for undo.
   What differs from the base is a change; what does not, is not. No clock decides who changed what.
3. **A question is about one field, and it blocks nothing.** This device keeps its value, Drive keeps its
   own, and everything else goes on syncing until somebody answers. An answer counts only for the value that
   the dialog showed. The app asks only about what a person types or picks (`askable.ts`). Settings never ask.
4. **Without a base, a careful union.** That is so at the first sync and for a new file. The newer row stands,
   and the exercises, answers and videos of both stay (ADR 0019). Older code drops `saves`. After it has
   written, the last version that older code wrote is the likely base of each row, and the app asks where
   nobody can tell who changed what. It does not ask when an old page has put an earlier version of a row
   back: the later one stands, as it does in older code.
5. **Older code is one more device.** Since version 8 of the database the library has tables of its own, so a
   tab that still runs older code cannot write over it. Such a tab, or the app after a rollback, keeps the old
   tables and syncs through Drive. What it has changed comes over when the new code starts, and in every sync (`olderCode.ts`).

**What else we looked at.** A higher database version alone does not shut out an old tab: Dexie closes the
database under it and opens it again at the version that it finds. Correcting clocks helps against wrong
clocks only, not against lost answers and crossing uploads. The first draft of this design lost an edit in
488 of 500 histories of a small model: its base mixed parts of several versions, it did not store its
questions, and its saves had no numbers. So the base is always a version that existed, or the merge of two.

**What it costs.** About 10 copies of the library on the device. A device that still runs older code goes on
merging by clocks, so until it loads the new code it can still lose a change, as before.

How it works in detail: [`src/encore/ARCHITECTURE.md`](../../src/encore/ARCHITECTURE.md) § Sync. What proves
it: `repertoireSyncCases.test.ts` and `repertoireSyncHistories.test.ts`. The other apps still work as
described from here on.

## Context

Labs portfolio apps (Stanza, Scales, Gesture, Zine Box) and Encore sync user data to Google Drive.
Users expect Dropbox-like behavior: background merge, no modals for routine divergence.

Historically, **cloud divergence** (Drive file newer than last seen) was treated as a **user conflict**.
Stanza used `prompt_when_both_edited`: any time the cloud moved and the local library also changed
since the last backup, [`LabsDriveConflictDialog`](../../src/shared/google/LabsDriveConflictDialog.tsx)
asked the user to **Merge and upload**, **Use this device only**, or **Cancel** — without a per-row
diff. That is:

1. **Obtrusive** — minor updates on another device trigger a blocking modal.
2. **Scary** — "Use this device only" can overwrite Drive; users lack enough information to choose.
3. **Inconsistent** — Gesture, Scales, and Zine Box already use `silent_union`; Encore already
   merged by itself and showed [`SyncConflictReviewDialog`](../../src/encore/components/SyncConflictReviewDialog.tsx)
   only for rows that both sides had changed.

ADR [0006](0006-stanza-drive-backup-merge-and-restore.md) documented Stanza's coarse conflict prompt.
ADR [0019](0019-encore-non-destructive-sync-merge.md) established non-destructive, content-aware merge
for Encore. This ADR unifies the **prompt policy** across all Drive-synced apps.

## Decision

**Divergence is not conflict. Auto-merge by default. Prompt only when the same stable entity was
edited on both sides since the last sync baseline and auto-merge would drop non-empty content.**

1. **Silent union is the only portfolio policy.** Deprecate `prompt_when_both_edited`. All portfolio
   apps (including Stanza) use `silent_union`: auto-pull and manual backup merge remote into local
   and push without a coarse dialog.

2. **True conflict = row-level `needsReview`.** Shared analysis
   ([`labsPortfolioConflictAnalysis.ts`](../../src/shared/drive/labsPortfolioConflictAnalysis.ts))
   classifies entities as `localOnly`, `remoteOnly`, `bothEdited` (auto-resolvable), or
   `needsReview`. Block the user only when `needsReview.length > 0`.

3. **Review UI is per-row and content-aware.** Shared
   [`LabsPortfolioConflictReviewDialog`](../../src/shared/google/LabsPortfolioConflictReviewDialog.tsx)
   lists only conflicting rows with stakes summaries (counts, timestamps). Choices are **Keep this
   device** / **Use Drive** per row, then **Apply choices and sync**. Never a bare "Use Drive" for
   the whole library on the default path.

4. **Replace-entire-library is not everyday sync.** Demote "Use this device only" / overwrite Drive
   to Restore → Advanced with explicit confirmation.

5. **Safety nets remain mandatory:** pre-merge undo snapshots, Undo last sync, blocking jobs during
   bulk work, auto-push gated until pull, tombstones for deletions, non-destructive field merge
   (filled beats empty — ADR 0019 principles).

6. **Encore keeps its content-aware sub-entity merge** (ADR 0019) and may share analysis types /
   dialog shell; portfolio apps implement app-specific dry-run detectors (e.g. Stanza markers).

### Pull flow (all portfolio apps)

```text
Fetch remote envelope
  → analyzeConflict(local, remote, syncMeta)
  → if needsReview empty: mergePayload + optional snackbar + allow auto-push
  → else: open LabsPortfolioConflictReviewDialog
       → on apply: merge with per-row choices + push
```

`assessLabsDriveBackupConflict` remains for **diagnostics and copy only** (divergence reasons).
It must not gate the user by itself.

## Consequences

- **Positive:** Routine multi-device use feels like Dropbox. Users are not asked to judge merges they
  cannot see. Stanza matches Gesture/Scales/Zine Box.
- **Positive:** When a true conflict appears, the UI shows what is at stake per row.
- **Trade-off:** False negatives (silent loss) are mitigated by non-destructive merge, dry-run
  detectors, and undo snapshots — characterization tests are required before removing any prompt.
- **Trade-off:** False positives (too many review dialogs) are tuned per app; Stanza's richer
  metadata merge should keep dialogs rare.
- **Supersedes ADR 0006 conflict UX only** — auto-pull/push, tombstones, and undo snapshots in
  ADR 0006 remain in force.

## Alternatives considered

- **Keep Stanza's coarse dialog** — rejected; users report it as scary and uninformative.
- **Always prompt on first device** (`drive_nonempty_first_device`) — rejected; silent union + undo
  is safer and less interruptive for a solo multi-browser workflow.
- **CRDT / operational transform** — out of scope for static-hosted Dexie + JSON envelopes.

## Links

- [`docs/LOCAL_FIRST_SYNC.md`](../LOCAL_FIRST_SYNC.md) — architecture, divergence vs conflict
- [`docs/DRIVE_SYNC_DATA_LOSS_PREVENTION.md`](../DRIVE_SYNC_DATA_LOSS_PREVENTION.md) — guard matrix
- [ADR 0006](0006-stanza-drive-backup-merge-and-restore.md) — Stanza backup (conflict UX superseded)
- [ADR 0019](0019-encore-non-destructive-sync-merge.md) — Encore content-aware merge
- [`src/shared/drive/labsPortfolioConflictAnalysis.ts`](../../src/shared/drive/labsPortfolioConflictAnalysis.ts)
- [`src/shared/google/LabsPortfolioConflictReviewDialog.tsx`](../../src/shared/google/LabsPortfolioConflictReviewDialog.tsx)
