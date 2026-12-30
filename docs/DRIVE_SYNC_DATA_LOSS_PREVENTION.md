# Drive sync — data-loss prevention (P0)

**Mission:** Users must not unexpectedly lose work in Google Drive–synced Labs apps. Treat every sync/merge/delete change as a **data-loss risk** until the guardrail checklist below is satisfied.

**Who reads this:** Humans triaging sync bugs; **LLM agents** before editing `*DriveMerge*`, `*DriveBackup*`, envelope schemas, delete UX, or conflict UI.

**Related:** [`LOCAL_FIRST_SYNC.md`](LOCAL_FIRST_SYNC.md) (architecture) · [`SYNC_AND_AUTH_MAP.md`](SYNC_AND_AUTH_MAP.md) (app map) · skill **`labs-drive-backup`** · ADR [0019](adr/0019-encore-non-destructive-sync-merge.md) · ADR [0020](adr/0020-silent-union-sync-row-conflicts-only.md)

---

## Defense in depth (layers)

| Layer                         | What it protects                              | Where                                                                                                                                                        |
| ----------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **1. Local working copy**     | Offline edits survive refresh                 | Dexie / reducer — always write locally first                                                                                                                 |
| **2. Auto-push gate**         | Empty/sparse device cannot clobber rich cloud | `labsDriveSyncGuard.ts` — no push until pull or manual backup                                                                                                |
| **3. Merge safety**           | Filled beats empty; union by stable id        | `encoreRepertoireMerge.ts` (ADR 0019); portfolio `*DriveMerge.ts`                                                                                            |
| **4. Tombstones**             | Deletes/removals do not resurrect on pull     | Envelope + merge filter — see § Deletion                                                                                                                     |
| **5. Pre-merge undo**         | Roll back a bad pull/merge on this device     | `*UndoSnapshots.ts` + Restore dialog                                                                                                                         |
| **6. Drive revision history** | Recover after cloud overwrite                 | Encore: `encoreRecoveryRunner.ts`; portfolio: `labsPortfolioDriveHistoryRecovery` MVP + Drive versions                                                       |
| **7. Tab-close flush**        | Local-only window before push                 | Encore + portfolio `useLabsDrivePortfolioAutoSync` (`visibilitychange→hidden`, `pagehide`) + persisted needs-push flag (localStorage, survives tab kill)     |
| **8. Forgiving UX**           | User cannot pick blindly                      | Content-aware conflict copy; Undo last sync; blocking jobs during bulk work                                                                                  |
| **9. Parse-fail loud**        | Corrupt cloud file cannot look like "empty"   | `LabsDriveProgressUnreadableError` — pull throws, auto-push stays gated (factory + Stanza)                                                                   |
| **10. Multi-tab Web Lock**    | Two tabs cannot interleave pull/merge/push    | `withLabsDriveSyncLock` (`labsDriveSyncLock.ts`) around every pull + flush critical section — portfolio apps + Stanza. **Encore does without one** (‖ below) |
| **11. Last check on a merge** | A fault in a merge cannot drop a row unseen   | `labsDriveKeepEveryRow.ts`: a row that vanished with no delete record goes back in, and the crash alarm gets the count. Encore only, so far                  |

No single layer is sufficient. **Agents must not remove or bypass a layer** without an ADR and replacement.

---

## Synced vs local-only (by app)

| App          | Synced to Drive                                                                                                                                                                          | Local-only (not in backup)                                                    |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| **Encore**   | Repertoire JSON (songs, performances, extras, exercise runs, media **refs**); Originals shards; upload bytes in `Encore_App/`                                                            | Dirty-sync queue; upload caches                                               |
| **Stanza**   | `progress.json`; `main_audio/`, `stem_audio/` blobs; tombstones                                                                                                                          | `localAudioBlob`, thumbnails, analysis cache                                  |
| **Scales**   | Full progress envelope (exercises, tiers, history)                                                                                                                                       | Session snapshot, audio prefs                                                 |
| **Gesture**  | `progress.json`; pack metadata + `packFiles` index; draw history; tombstones; photo bytes in Drive folders                                                                               | Preview/session media cache; upload staging                                   |
| **Zine Box** | `progress.json`; comic PDFs in `comics/`; tombstones + stack membership removals                                                                                                         | Sample fixtures; blobs until uploaded                                         |
| **Lyrefly**  | `progress.json` (gallery summaries + project tombstones); full project package (`project.json`, layout, script, page/visual-dev JSON + blobs, archive, snapshots) under `projects/{id}/` | `dirtySync` ledger; page reference/mockup/character rows (not in package yet) |

**Rule:** If the UI shows it as “saved” or “backed up,” it must appear in the envelope **or** a documented sidecar path with upload **before** envelope write. See Stanza `main_audio/` parity in `stanza-drive-sync.mdc`.

---

## Sync stack divergence (who uses what)

New sync work must use `createLabsPortfolioDriveBackup`; custom hooks require an allowlist entry with rationale in [`labsPortfolioDriveHookGuardrails.test.ts`](../src/shared/drive/labsPortfolioDriveHookGuardrails.test.ts). Byte uploads are uniform: every app goes through the shared `driveFetch` upload path, which delegates to chunked resumable upload with 308-range recovery (`driveResumableUpload.ts`).

| App          | Stack                                                          | Conflict policy                                      | Tombstones                                                                | Sidecar bytes                                |
| ------------ | -------------------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------- | -------------------------------------------- |
| **Encore**   | Bespoke (`EncoreSyncContext` + `repertoireSync`)               | Silent auto-merge; row review dialog (ADR 0019/0020) | Exercise-run + song/performance tombstones (`encoreRepertoireTombstones`) | Upload bytes in `Encore_App/`                |
| **Stanza**   | Custom hook (allowlisted) — media hydrate + overlay dual-write | Row review (ADR 0020)                                | `stanzaDriveTombstones` + YouTube tombstones                              | `main_audio/`, `stem_audio/` before envelope |
| **Scales**   | Factory                                                        | Silent union (ADR 0020)                              | n/a — no delete UX yet (add before shipping deletes)                      | None (JSON only)                             |
| **Gesture**  | Factory (folder reconcile + photo reindex via sidecar hooks)   | Silent union + row review (ADR 0020)                 | `gestureDriveTombstones`                                                  | Photo bytes in Drive pack folders            |
| **Zine Box** | Factory                                                        | Silent union (ADR 0020)                              | Zine tombstones + stack membership removals                               | Comic PDFs in `comics/`                      |
| **Lyrefly**  | Factory                                                        | Silent union (ADR 0020)                              | `lyreflyDriveTombstones` (projects)                                       | Project packages under `projects/{id}/`      |

---

## Guard parity matrix

| Guard                                | Encore      | Stanza                 | Scales             | Gesture          | Zine Box       | Lyrefly    |
| ------------------------------------ | ----------- | ---------------------- | ------------------ | ---------------- | -------------- | ---------- |
| Auto-push gated until pull           | ✅          | ✅                     | ✅                 | ✅               | ✅             | ✅         |
| Pre-merge undo snapshot              | ✅          | ✅ (Dexie)             | ✅                 | ✅               | ✅             | ✅         |
| Delete tombstones + merge filter     | ✅†         | ✅                     | n/a‡               | ✅               | ✅             | ✅         |
| Multi-tab Web Lock                   | ❌‖         | ✅                     | ✅                 | ✅               | ✅             | ✅         |
| Content-aware merge (filled > empty) | ✅ ADR 0019 | markers/mix heuristics | sparse-remote test | union + tags     | union + stacks | union      |
| Conflict UI when stakes are high     | row review  | row review (ADR 0020)  | row review         | row review       | row review     | row review |
| 412 etag retry on push               | ✅          | ✅                     | ✅                 | ✅               | ✅             | ✅         |
| Writes only over the version merged  | ✅††        | ✅                     | ✅                 | ✅               | ✅             | ✅††       |
| Visibility/tab-close push flush      | ✅¶         | ✅¶                    | ✅¶                | ✅¶              | ✅¶            | ✅¶        |
| In-app Drive revision recovery       | ✅          | ✅ portfolio MVP       | ✅ portfolio MVP   | ✅ portfolio MVP | ✅             | ✅         |
| Core CRUD without Google             | ✅          | ✅                     | ✅                 | ❌ (packs)§      | ✅             | ✅         |
| Merge/delete regression tests        | ✅ unit     | ✅ unit                | ✅ unit            | ✅ unit          | ✅ unit        | ✅ unit    |
| E2e merge/tombstone smoke            | ✅ shared   | ✅ shared              | ✅ shared          | ✅ shared        | ✅ shared      | ✅ shared  |

† Encore: exercise-run deletes use `encoreExerciseRunTombstones`; song/performance deletes use
`encoreRepertoireTombstones` — clocked tombstones (`id -> deletedAt`) honored by the pull,
conflict-**analysis**, and conflict-resolve merge filters, so a delete does not resurrect, a settled
delete is never surfaced as a conflict choice the merge would then discard, **and** a restored/re-edited
row with a newer clock supersedes its tombstone (no cross-device undo loss). Every change a person makes
to a song, a performance or the settings goes through `src/encore/db/libraryWrites.ts`, which saves the
row, its push mark and its delete record in one transaction and gives undo a new clock. Each ✅ for songs
and performances has a behavior test (listed under ††), so a layer cannot go missing while the doc still
claims it.
`driveSyncLayerPresence.test.ts` keeps the few rows that have none: Originals tombstones, the merge
policies, the "Not backed up" text.

‡ Scales has no delete-progress UX yet; add tombstones before shipping reset/delete.

‖ Encore's sync does not take the shared `withLabsDriveSyncLock`, so two Encore tabs can interleave.
They do double work but lose nothing: a merge reads this device's rows inside the transaction that writes
them, and a push mark goes only when its own row has been seen on Drive (`repertoireSyncCases.test.ts`,
"two tabs on one database").

†† A device overwrites a Drive file only while Drive still holds the version it last merged or
wrote; otherwise it pulls and merges first (`labsDriveWriteBaseline.ts`, red-team #10). The envelope
is not the only file: Lyrefly rewrites every project-package file whole, so each one carries its own
recorded version (`lyreflyPackageFileBaselines.ts`, red-team #26). A file with no recorded version
is adopted only for a comic this device holds with no pending pull, after progress.json checks out:
forcing a merge there would union Drive back in and restore deleted pages. So the factory checks
progress.json **before** uploading sidecars. Encore Originals records, per song, the manifest
`updatedAt` it last merged (`originalsSyncedClocks`) and pins the manifest and each shard write with
If-Match. Encore's library file keeps its version in Dexie (`syncMeta.lastRemoteModified`), next to the
rows and push marks it belongs to, so it holds after a reload. A push looks at the file's version first,
and pulls and merges when it has moved.

`If-Match` is an extra for Encore's library. It works with or without the ETag, and it is not known
whether Drive sends one to a web page. Without it, two devices can write in the same moment, and the
later write replaces the earlier one. What protects the data then:

- A push mark is cleared only after this device has looked again and seen its own write on Drive.
- A merge compares contents, not marks. A row that Drive lacks, or holds an older copy of, and that nobody
  deleted is sent again. So the earlier write is back after that device's next sync.
- An everyday save that finds a newer version pulls, merges and writes once more.

`repertoireSyncHistories.test.ts` plays random histories of two devices through the real sync and
database, `repertoireSyncCases.test.ts` the known ones by name. Both run every one twice, with the ETag
readable and hidden, and end with nothing lost.
Characterization tests: `lyreflyPackageWriteBaseline.test.ts`, `originalsWriteBaseline.test.ts`,
`repertoireSync.test.ts`, `repertoireSyncCases.test.ts`, `repertoireSyncHistories.test.ts`,
`repertoireSyncLastCheck.test.ts`, `encoreRecoveryRunner.test.ts`, `libraryWrites.test.ts`,
`EncoreActionsContext.test.tsx`, `EncoreSyncContext.test.tsx`.

§ Gesture pack upload/link is Drive-first; tags/source edit Dexie-first. Empty states say Google is required for new collections.

¶ Portfolio apps: shared flush in `useLabsDrivePortfolioAutoSync.ts` (same pattern as Encore). Hiding the tab sends the save (`EncoreSyncContext.test.tsx`). Closing it can cut the save short; the push marks stay, and the next visit sends it. Shared e2e: `e2e/smoke/drive-sync-merge-guards.spec.ts`.

---

## Agent checklist — before merging sync code

### Any new synced field

- [ ] Added to envelope schema + export + merge (union or field heuristic)
- [ ] Merge test: local edit + remote edit → both preserved or explicit user choice
- [ ] Sidecar uploaded **before** envelope if bytes live outside JSON
- [ ] Post-merge hydrate if sidecar referenced from merged rows
- [ ] `notify*LocalChange({ immediate: true })` on bulk import (auto-sync priming skip)

### Delete or “remove from collection” UX

- [ ] Tombstone on user action (local ring + envelope field on next push)
- [ ] Merge honors tombstone **before** unioning lists/maps
- [ ] Test: delete on A → pull from B that still has row → row **stays deleted**
- [ ] Toast/report copy: user-visible adds/updates only (no overlap-only “merged N” noise)

### Merge or conflict policy change

- [ ] Read ADR 0019 + app `*DriveConflict.ts`
- [ ] Update [`LOCAL_FIRST_SYNC.md`](LOCAL_FIRST_SYNC.md) policy table if prompt behavior changes
- [ ] Undo snapshot before destructive merge (`snapshotBeforeMerge` / factory)
- [ ] Never offer blind “Use Drive / Keep device” for rows with rich embedded content
- [ ] The merge result goes through `keepEveryRow` before any write (`labsDriveKeepEveryRow.ts`)
- [ ] An answer to a conflict stamps the kept row with a new clock, and counts only for the copies it showed

### Push / auto-sync lifecycle

- [ ] `labsDriveAutoPushAllowed` not bypassed on fresh devices
- [ ] Debounced push flushed on tab hide (`visibilitychange→hidden`, `pagehide`)
- [ ] 412 → pull → rewrite envelope (factory pattern)
- [ ] Every file the push **overwrites** (not just the envelope) is written only over the Drive version this device merged — record the version on pull and on write, refuse and pull when it moved (`labsDriveWriteBaseline.ts`)
- [ ] A push mark is cleared only after this device has seen the row on Drive
- [ ] Two devices, played at random: `src/shared/drive/test/twoDeviceHistories.ts` drives an app's real sync through histories and prints the shortest one that loses something
- [ ] Long jobs use `withBlockingJob` + `beforeunload` while active

---

## UX forgiveness (human error)

| Pattern                          | Intent                                                                    |
| -------------------------------- | ------------------------------------------------------------------------- |
| **Undo last sync**               | Revert pre-pull snapshot without Drive archaeology                        |
| **Restore from Drive**           | Pull latest cloud envelope when local is corrupt                          |
| **Encore Recover lost data**     | Scan Drive revisions + local snapshots for richer copies                  |
| **Row-level conflict review**    | Prompt only when `needsReview` rows exist (ADR 0020); show stakes per row |
| **Encore content-aware merge**   | Filled answers never lost to empty (ADR 0019)                             |
| **Blocking job + keep tab open** | Prevent navigating away mid-upload/merge                                  |
| **Clear site data warning**      | Restore dialog copy — undo rings lost; Drive remains fallback             |

Avoid: destructive actions without confirm; coarse LWW on compound rows; silent overwrite toasts that look like success.

---

## Stress scenarios (stewardship + ≤1-day blast radius)

| Scenario                                                   | Expected defense                                                                   | Status                                                        |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Fresh/empty device auto-pushes and clobbers rich cloud     | Auto-push gated until pull / manual backup                                         | ✅ `labsDriveSyncGuard`                                       |
| Bad merge on this device                                   | Pre-merge undo snapshot + Undo last sync                                           | ✅                                                            |
| Accidental empty overwrite of `progress.json` / repertoire | Drive revision history + **daily `keepForever` pin**                               | ✅ pin via `maybePinDailyDriveFileRevision`                   |
| Gesture “delete Drive photos” on a linked personal folder  | Refuse trash unless under Gesture Reference Packs                                  | ✅ `GestureDriveTrashStewardshipError`                        |
| Encore organize-duplicates trash in a user override folder | Trash only files under `Encore_App/`                                               | ✅ ancestry filter in dedup                                   |
| Permanent delete of foreign Drive files                    | Labs only **trashes** (never `files.delete`)                                       | ✅                                                            |
| Clear site data                                            | Undo rings wiped (localStorage **and** IndexedDB); Drive + pinned revisions remain | ✅ Honest limit — recover via Drive history / pins            |
| Encore Originals whole-row LWW                             | Newer sparse shard can beat richer older                                           | ✅ `mergeOriginalSongPreservingContent` on pull               |
| Lyrefly same-row cross-device edits after hydrate          | Local wins; remote improvements not merged                                         | ✅ package field merge + re-download when summary clock newer |

**Honest limit:** We cannot make “impossible to write a bug” absolute while OAuth can open user-picked folders. We **can** refuse high-blast trash outside Labs trees and keep cloud history dense enough that a bad day is recoverable.

## API rate limiting (abuse / ban prevention)

The 11 data-loss layers above protect the user's **content**. They do **not** protect the user's Google
**account** from API abuse: a stray timer-constant edit or a fan-out (parallel shard upload, thumbnail
grid storm) could burst Drive requests past Google's per-user quota and into abuse-detection / ban
territory. That gap is closed at the shared choke point every app's reads and writes flow through —
[`driveFetch`](../src/shared/drive/driveFetch.ts), backed by
[`driveRequestGovernor.ts`](../src/shared/drive/driveRequestGovernor.ts) (Drive red-team rec #3):

| Governor                  | What it prevents                                         | How                                                                                    |
| ------------------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| **Bounded concurrency**   | Fan-out burst (shard upload, thumbnail storm)            | Module-level semaphore caps in-flight requests at `DRIVE_MAX_CONCURRENT_REQUESTS` (6)  |
| **Full-jitter backoff**   | Synchronized retry waves (the abuse-detection signature) | 429/5xx/network retries use exponential backoff with full jitter — never a fixed delay |
| **`Retry-After` honored** | Retrying before Google says the door is open             | 429/503 wait **at least** the header value (delta-seconds or HTTP-date) before retry   |

Transparent to callers: 2xx and non-retryable errors (400/403/404/**412 etag**/…) are returned
unchanged; only retry/concurrency **timing** changes. Ad-hoc per-caller `[0, 500, 1500]` retry loops
were removed in favor of this single governed path (no nested retries).

**Scope:** every OAuth Drive request takes a governor slot. Resumable byte uploads
(`driveResumableUpload.ts`) keep their own XHR path, because `fetch` treats Drive's 308 as a
redirect, but the session start, each chunk and each status query take a slot. A 429/5xx waits
`Retry-After` plus jitter and gives up after `DRIVE_MAX_RETRY_ATTEMPTS` such retries, as `driveFetch`
does. Revision pinning (`driveUpdateRevisionKeepForever`) goes through `driveFetch`. [`driveRequestChokePointGuardrails.test.ts`](../src/shared/drive/driveRequestChokePointGuardrails.test.ts)
finds every source file that names a Drive API host and fails on one that is neither governed nor
exempt by name. The one exemption is guest API-key reads (`buildPublicDriveAltMediaUrl.ts`), which
are not requests on the owner's account. Adjust `DRIVE_*` constants in `driveRequestGovernor.ts`;
do not reintroduce fixed-delay retry loops at call sites. The auto-pull floor
(`LABS_DRIVE_AUTO_PULL_MIN_INTERVAL_MS >= 60s`) is guarded by behaviour in
`useLabsDrivePortfolioAutoSync.test.ts`: a minute of focus events triggers no second pull.

---

## Testing expectations

---

## Known gaps (tracked)

| Priority | Gap                                                | Mitigation today                                                                                                                                                         |
| -------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| P1       | Stanza ↔ Encore dual stores                        | Federated overlay ADR accepted; not wired ([`design-explorations/stanza-encore-overlay-migration.md`](design-explorations/stanza-encore-overlay-migration.md))           |
| P1       | Gesture local-blob packs                           | Drive-first empty copy + Dexie-first tags/source                                                                                                                         |
| P2       | Scales delete UX                                   | No delete shipped                                                                                                                                                        |
| P2       | Multi-tab same app (portfolio apps + Stanza)       | Closed — `withLabsDriveSyncLock` Web Lock serializes pull/merge/push across tabs                                                                                         |
| P2       | Encore: an edit can lose with no question          | An edit that reaches Drive late has a clock older than this device's last sync, so a newer edit here replaces it. Drive's history keeps it. Needs a clock per synced row |
| P2       | Encore: some removals come back                    | A merge joins lists and prefers filled settings, so a removed video, venue or saved search, or an emptied setting, returns. Needs delete records of their own            |
| P2       | Clear site data wipes undo rings                   | Expected — rings are IndexedDB; recovery = Drive revisions / pins / Recover UI                                                                                           |
| P2       | Lyrefly project delete has no UI yet               | `deleteLyreflyProject()` exists; no gallery delete action yet                                                                                                            |
| P2       | Lyrefly package bytes outside envelope revision UI | Drive file versions on `projects/{id}/`; envelope recovery covers gallery only                                                                                           |

Add rows to [`PROCESS_BACKLOG.md`](PROCESS_BACKLOG.md) when discovered; remove when fixed.

**Red-team (2026-07-21):** a multi-agent adversarial audit produced [`DRIVE_SYNC_REDTEAM_2026-07.md`](DRIVE_SYNC_REDTEAM_2026-07.md) — 32 confirmed findings. Fixed: history-recovery revision ordering (#25), placeholder/`schemaVersion` decoupling (#23). Tracked remainder in `PROCESS_BACKLOG.md` § Drive-sync red-team. **Note:** the 11 layers above defend _data loss_, not _API abuse_ — that is the request governor's job (§ API rate limiting).

---

## Testing expectations

**Unit (required on touch):**

- `*DriveMerge.test.ts` — tombstone, union, sparse-remote, marker/mix heuristics
- Encore: `encoreRepertoireMerge.test.ts`, `encoreDataRecovery.test.ts` (Because of You regression), and for the sync `repertoireSyncCases.test.ts` + `repertoireSyncHistories.test.ts` (`ENCORE_SYNC_SOAK=1` plays 15,200 histories per ETag mode)
- Shared: `labsDriveSyncGuard.test.ts`, `useLabsDrivePortfolioAutoSync.test.ts`

**E2e (Node merge guards — no OAuth):** [`e2e/smoke/drive-sync-merge-guards.spec.ts`](../e2e/smoke/drive-sync-merge-guards.spec.ts)

- Tombstones: Zinebox comics, Lyrefly projects, Encore exercise runs
- Empty-device auto-push gate (`labsDriveAutoPushAllowed`)
- Content-aware: Originals lyrics + repertoire exercise answers vs newer sparse
- Scoped on encore / zinebox / gesture / stanza / lyrefly via `APP_SMOKE_SPECS`

---

## Incident response (for humans)

1. **Stop the bleeding** — disable auto-merge if a bad release shipped; tell user not to close tab.
2. **Undo last sync** on affected device (account menu).
3. **Encore:** Run **Recover lost data from history** before manual Drive edits.
4. **Drive web UI:** File → Manage versions on `progress.json` / `repertoire_data.json`.
5. **Root cause** → ADR or this doc + regression test + `AGENT_INVARIANTS.md` row.

Root cause class: **`missing invariant`** or **`test gap`** — see [`CONTINUOUS_PROCESS_IMPROVEMENT.md`](CONTINUOUS_PROCESS_IMPROVEMENT.md).
