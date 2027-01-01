# ADR 0033: Lyrefly as a cross-platform comic drawing studio

## Status

**Accepted** (January 2027, revised after architecture review). Replaces the tracker-first framing of Lyrefly while preserving every existing Drive file and Dexie table from [ADR 0031](0031-lyrefly-ideas-and-works.md) and [ADR 0032](0032-other-apps-read-encore-originals.md).

## Context

Lyrefly grew into 14,300+ lines of project-tracking UI (Kanban Workbench, linear 4-step Workflow Stepper with manual checkmarks, Editor-vs-Profile split, Material React Table, Art Versions snapshot manager, Press/Memories panel, and a top-level Identities tab), while its `Draw` stage could only upload flat PNGs exported from Procreate. Because drawing happened outside Lyrefly, every visit was pure clerical catch-up.

The owner wants to rebuild Lyrefly from the ground up as a **comic-first drawing studio** with built-in library, script, palette, texture, lettering, spread, and print integration:

1. **Web-first, cross-platform core** in `tiffz/labs` for instant draw → code → reload iteration on iPad, desktop, and phone.
2. **Progressive enhancement seam** so a future native iPadOS Metal canvas shell (or Android pocket sketchpad shell) can swap in underneath the exact same web UI without rewriting domain or UI code.
3. **Zero data loss** on every existing Lyrefly comic, page revision, script, visual-dev asset, sketchbook seed, identity, collection, and archive record already stored in Dexie and Google Drive.
4. **Aggressive pruning** of tracker/admin chrome so organization happens as an automatic byproduct of drawing.

## Decisions

### 1. IPC-safe `CanvasEnginePort` boundary (progressive enhancement)

All React UI, comic domain state, palettes, script drawers, and Drive sync talk to the drawing surface exclusively through `CanvasEnginePort` (`src/lyrefly/studio/engine/canvasEnginePort.ts`).

- **Serializable contract:** No `HTMLCanvasElement`, `CanvasRenderingContext2D`, `ImageData`, `ImageBitmap`, or `Blob` crosses `CanvasEnginePort`. Every image/tile payload crosses as `Uint8Array` + `mimeType` and every brush/layer/vector spec crosses as plain JSON, so a future iPadOS `WKWebView` ↔ Swift/Metal bridge implements `CanvasEnginePort` directly over `messageHandlers`.
- **Single source of truth:** Dexie owns `LyreflyCanvasDoc`; the engine mounts into a viewport slot, renders strokes/layers/vectors in-engine during pan/zoom, and answers async `exportDirtyTiles` / `exportCompositePng` / `exportLayerPngs` calls.
- **Default implementation:** `WebCanvasEngine` (sparse 512×512 tiled layers, viewport-sized display canvas, Pointer Events with `getCoalescedEvents` + `getPredictedEvents` progressive fallback, Apple Pencil palm-rejection lock, Pentel Pocket Brush Pen kinematics + sibling graphic pens, Procreate `.brush`/`.brushset` & Photoshop `.abr` stamp support, comic-speed flatting, live textures/gradients, vector panels & speech bubbles).
- **Reversibility:** High (two-way door) because the boundary is enforced by a guardrail test from day one.

### 2. Additive Dexie v8 (`ArrayBuffer` tiles) + immutable content-addressed Drive sidecars

- **Dexie v8 (strictly additive):** Keep all 23 existing tables intact. Add:
  - `pageCanvasDocs: 'pageNodeId, projectId, updatedAt'`
  - `canvasTileBlobs: 'id, pageNodeId, [pageNodeId+layerId], projectId, dirty, lastAccessedAt'` — keyed by `${pageNodeId}:${layerId}:${tx}:${ty}`, storing **`bytes: ArrayBuffer` + `mimeType`** (avoiding WebKit IndexedDB `Blob` file-descriptor exhaustion crashes).
  - `canvasCompositeBlobs: 'pageNodeId, projectId'` — stores `{ pageNodeId, projectId?, contentHash, bytes: ArrayBuffer, mimeType, driveFileId?, updatedAt }` for instant Shelf covers, Book Preview, and exports without mutating immutable `PageRevision` rows.
  - `canvasStrokeLogs: 'id, pageNodeId, projectId'` — optional compact quantized stroke samples (strictly off the blocking sync path).
  - `studioTextures: 'id, updatedAt'` + `studioTextureBlobs: 'id'` (`ArrayBuffer`) — custom image textures stored locally in Dexie v8 (`builtin:*` presets never upload; cross-device Drive studio-asset sync is a follow-up).
  - `studioBrushes: 'id, updatedAt'` + `studioBrushBlobs: 'id'` (`ArrayBuffer`) — user-imported Procreate/ABR tips & tuned presets stored locally in Dexie v8.
- **Immutable `PageRevision` preserved (B1 resolution):** Never overwrite or reuse a `PageRevision` row for live canvas edits. `PageRevision` stays write-once immutable for legacy uploaded art. Shelf covers, Book Preview, and Studio exports prefer `canvasCompositeBlobs` when a `pageCanvasDoc` exists, falling back cleanly to `activeRevisionId` / `revisionBlobs` for legacy comics — and exports default to **live active pages** (not legacy `finalArtVersionId`, which stays preserved in `project.json`).
- **Content-addressed immutable tiles & non-destructive two-device merge (B2 resolution):**
  - Every dirty tile uploads as a new immutable Drive file (`pages/{nodeId}/canvas/tiles/{layerId}__{tx}_{ty}__{hash8}.png`), verified via `verifyUploadedSidecarSize` _before_ `pages/{nodeId}/canvas/page.json` is written.
  - `canvas/page.json` (`schemaVersion: 1`) records per-layer `id`, `updatedAt`, `deletedAt` tombstone, per-tile `{ version, contentHash, baseContentHash?, driveFileId?, updatedAt, empty?: true }`, `compositeHash`/`compositeDriveFileId`, and vector `deletedVectorIds` tombstones.
  - **Merge algorithm (`mergeLyreflyCanvasDoc`):**
    1. Layers merge by stable `id`, honoring `deletedAt` tombstones.
    2. Disjoint tiles within a layer auto-merge by comparing `(contentHash, baseContentHash, updatedAt)` so erased/empty tiles stay empty.
    3. If **both** devices changed the **same `(layerId, tx, ty)`** from the same base to different `contentHash` values, **never drop either side**: fork the remote layer into a sibling layer (`"{name} (other device)"`) pointing to the remote's immutable tile `driveFileId`s (zero lost strokes, zero extra uploads).
    4. Vector panels and speech bubbles merge by stable `id` + `updatedAt` + `deletedVectorIds` tombstones.
  - Every canvas save bumps `ComicProject.updatedAt` so remote pull clocks stay accurate.
- **Dirty-page-only writes & lazy tile hydration (B3 resolution):**
  - Canvas writes are scoped strictly to dirty pages (`dirtySync` kind `'page_canvas'`), never rewriting clean pages' manifests on unrelated edits.
  - Project sync pulls `canvas/page.json` + composite preview eagerly; individual 512×512 tiles hydrate lazily on page open (bounded concurrency, persisting each `driveFileId` as it finishes). Fail-closed `missingSidecars` only blocks when a **dirty unsynced** tile (`!driveFileId`) lacks local bytes, never for evicted clean tiles.
- **Legacy page hydration (lazy & linked):** Opening a legacy `PageNode` with an uploaded `PageRevision` PNG and no `pageCanvasDoc` displays it immediately via a locked `linkedRevisionId` reference layer without copying tiles or creating a `pageCanvasDoc` until the artist actually draws or edits.
- **Loose Sketches (B4 resolution):** Loose sketches and Phone Pocket Sketchpad entries are stored as `SketchbookSeed` rows (`kind: 'image'`, composite PNG synced via existing `Lyrefly/sketchbook/`) with optional layered `LyreflyCanvasDoc` keyed by `sketch:${seedId}` synced under `Lyrefly/sketchbook/canvases/{seedId}/`. Existing text/link/file `SketchbookSeed` rows open in a read-only viewer on the Shelf so drawing never clobbers them; Encore song sources (ADR 0032) and `#/collections/:id` remain accessible and untouched.
- **Brand Kits & Character Palettes (B5 resolution):**
  - `LyreflySeries.brandKit` merges via **non-empty preserves** (`preferredUnlessUnset` in `lyreflyIdentitiesMerge.ts` — an older device renaming a series never wipes `brandKit`; explicit `null` clears it).
  - `ComicProject.characterPalettes` merges via id-union + per-palette `updatedAt` + `deletedAt` tombstones in `PROJECT_MERGE_POLICY` (`lyreflyPackageFieldMerge.ts`).
- **iPad Safari memory budget (B6 resolution):**
  - Viewport-sized display `<canvas>` only (never allocate a full-page 600 DPI `<canvas>` on every frame).
  - Working web pages default to **300 DPI** (e.g., `1988×3075` = 6.1 MP; spreads bounded to ≤12 MP on web, staying well inside iOS Safari's 16.7 MP single-canvas limit).
  - Sync composites cap at `1600px` long edge; evicted/temporary canvases explicitly zero `width = 0; height = 0`.
  - Deleting a page or project cascades cleanup across `pageCanvasDocs`, `canvasTileBlobs`, `canvasCompositeBlobs`, and `canvasStrokeLogs`.

### 3. Procreate interoperability via `.psd`, never writing `.procreate`

- Lazy-load `ag-psd` (MIT) for 1-tap layered `.psd` export/import (0 KB on initial bundle).
- Do not write Savage's undocumented `.procreate` archive format.
- Import Procreate `.brush`/`.brushset` (`Shape.png` + `Grain.png` + best-effort `Brush.archive` scalars) and Photoshop `.abr` sampled tips.

### 4. Two-surface simplified UX + aggressive pruning

- **Pruned UI (all existing Drive data preserved):** Kanban Workbench board, 4-step Workflow Stepper & completion checkboxes, Editor-vs-Profile split, Material React Table view (~107 KB saved), Art Versions panel/dialog, Press/Memories panel, top-level Identities tab.
- **Two surfaces:**
  1. **Studio Shelf** (Riso Cube gallery): Resume-last-page bar, **Loose Sketches** strip (`+ Sketch` opens blank canvas immediately; existing notes/collections stay reachable), and **Comics** grid sorted by last touched with Brand/Series filter pills, plus the **Brand Kits** sheet.
  2. **Drawing Canvas Studio**: Full-bleed paper canvas, Pentel Pocket Brush Pen + graphic ink pens + live Feel Tuning drawer, comic flatting (Lasso Fill, Reference Expand Bucket, Close-and-Fill, Live Gradients), Live Textures, Vector Panels & Script-Connected Speech Bubbles, Scoped Palettes (Comic / Characters / Brand / Oklch Ramp), Page/Spread filmstrip + 1-tap Book Preview, and dockable Script & Reference drawers.
- **Phone (`< 600px`):** Dedicated **Pocket Sketchpad** mode with 1-thumb ink/pencil/eraser/undo bar and 4-panel thumbnail preset.
- Legacy hash routes (`#/workbench`, `#/sketchbook`, `#/collections`, `#/collections/:id`, `#/identities`, `#/accounts`, `#/project/:id/*`) render directly into the matching Shelf, Collection, Brand Kits sheet, or Studio drawer without dead links.

## Alternatives

- **Pure native Swift + Metal iPad app first:** Breaks the minutes-long draw → vibe-code → reload loop and splits Lyrefly into two codebases. Kept as a progressive enhancement behind `CanvasEnginePort`.
- **Reusing one mutable `PageRevision` id (`canvas:${nodeId}`):** Rejected in architecture review (B1) because existing revision sync and `revisionBlobs` hydration assume immutable revisions.
- **Patching Drive tile files in place:** Rejected in architecture review (B2) because it destroys remote edits before 412 conflict detection.

## Consequences

- Every new synced field on `ComicProject`, `LyreflySeries`, and `LyreflyCanvasDoc` has an exhaustive merge policy and characterization test (including two-device disjoint tile auto-merge and same-tile layer-fork preservation).
- Fitness functions: `CanvasEnginePort` serializable-boundary guardrail, zero-data-loss legacy migration + Drive merge characterization tests, and responsive Playwright smokes across desktop, tablet, and phone.
